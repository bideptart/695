"use strict";
/* Which networks a company allows sign-in from, and the decision for one
 * request. THIS FILE IS A PORT, NOT THE SOURCE. The source is
 * `src/lib/ip-allowlist.ts` in the frontend repo - read that file's header for
 * the full design notes (IPv4 + IPv6 CIDR matching, break-glass, legacy data).
 *
 * `matches`, `isAllowed` and `evaluateIpAllowlist` must stay byte-identical to
 * the frontend copy; `scripts/verify-ip-allowlist.mjs` in the frontend repo
 * checks for their presence on every run, and a manual diff is the way to
 * confirm they still MATCH, not just exist. The frontend needs its own copy
 * because it ships in the browser and enforcement has to run without it; this
 * copy is what a request actually gets checked against.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.appendAudit = exports.MAX_CLIENT_AUDIT_ENTRIES = exports.migrateLegacyAllowlist = exports.isAllowed = exports.evaluateIpAllowlist = exports.canonicalizeCidr = exports.matches = exports.isValidCidr = exports.parseCidr = void 0;
/* --------------------------------------------------------------- IPv4 CIDR */
const IPV4_OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_ADDRESS_RE = new RegExp(`^${IPV4_OCTET}\\.${IPV4_OCTET}\\.${IPV4_OCTET}\\.${IPV4_OCTET}$`);
const ipv4ToInt = (address) => {
    const match = IPV4_ADDRESS_RE.exec(address);
    if (!match)
        return null;
    return ((Number(match[1]) << 24) |
        (Number(match[2]) << 16) |
        (Number(match[3]) << 8) |
        Number(match[4]));
};
/* --------------------------------------------------------------- IPv6 CIDR */
/* Expands to 8 groups of 16 bits, filling out a "::" contraction, and returns
   null for anything that is not a well-formed address. An IPv4-mapped address
   embedded in the last 32 bits (::ffff:192.0.2.1) is also accepted, because
   that is the exact shape Node/Express hand back for a v4 client on a
   dual-stack socket. */
const ipv6ToGroups = (address) => {
    let text = address.trim();
    if (text.startsWith('[') && text.endsWith(']'))
        text = text.slice(1, -1);
    const lastColon = text.lastIndexOf(':');
    const tail = text.slice(lastColon + 1);
    if (tail.includes('.')) {
        const v4 = ipv4ToInt(tail);
        if (v4 === null)
            return null;
        text = `${text.slice(0, lastColon + 1)}${((v4 >>> 16) & 0xffff).toString(16)}:${(v4 & 0xffff).toString(16)}`;
    }
    const halves = text.split('::');
    if (halves.length > 2)
        return null;
    const parseHextets = (part) => {
        if (part === '')
            return [];
        const pieces = part.split(':');
        const values = [];
        for (const piece of pieces) {
            if (!/^[0-9a-fA-F]{1,4}$/.test(piece))
                return null;
            values.push(parseInt(piece, 16));
        }
        return values;
    };
    if (halves.length === 1) {
        const groups = parseHextets(halves[0]);
        return groups && groups.length === 8 ? groups : null;
    }
    const head = parseHextets(halves[0]);
    const tailGroups = parseHextets(halves[1]);
    if (!head || !tailGroups)
        return null;
    const missing = 8 - head.length - tailGroups.length;
    if (missing < 0)
        return null;
    return [...head, ...new Array(missing).fill(0), ...tailGroups];
};
const parseCidr = (raw) => {
    const text = raw.trim();
    const slash = text.lastIndexOf('/');
    const host = slash === -1 ? text : text.slice(0, slash);
    const prefixText = slash === -1 ? null : text.slice(slash + 1);
    if (host.includes(':')) {
        const groups = ipv6ToGroups(host);
        if (!groups)
            return null;
        const prefix = prefixText === null ? 128 : Number(prefixText);
        if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128)
            return null;
        if (prefixText !== null && !/^\d{1,3}$/.test(prefixText))
            return null;
        return { family: 'v6', address: groups, prefix };
    }
    const v4 = ipv4ToInt(host);
    if (v4 === null)
        return null;
    const prefix = prefixText === null ? 32 : Number(prefixText);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32)
        return null;
    if (prefixText !== null && !/^\d{1,2}$/.test(prefixText))
        return null;
    return { family: 'v4', address: v4, prefix };
};
exports.parseCidr = parseCidr;
const isValidCidr = (raw) => (0, exports.parseCidr)(raw) !== null;
exports.isValidCidr = isValidCidr;
/* -------------------------------------------------------------- matching */
const v4Matches = (address, network, prefix) => {
    if (prefix === 0)
        return true;
    const mask = prefix === 32 ? 0xffffffff : (~0 << (32 - prefix)) >>> 0;
    return (address & mask) === (network & mask);
};
const v6Matches = (address, network, prefix) => {
    let remaining = prefix;
    for (let group = 0; group < 8; group += 1) {
        if (remaining <= 0)
            return true;
        const bits = Math.min(16, remaining);
        const mask = bits === 16 ? 0xffff : (0xffff << (16 - bits)) & 0xffff;
        if ((address[group] & mask) !== (network[group] & mask))
            return false;
        remaining -= bits;
    }
    return true;
};
/* Groups [0,0,0,0,0,0xffff,hi,lo] - an IPv4 address embedded in a v6 one,
   exactly what Node/Express hand back for a v4 client on a dual-stack socket
   (`::ffff:203.0.113.5`). Read down to a plain v4 int when this shape is seen,
   so a stored v4 CIDR still matches a client whose address happens to arrive
   in this form - the alternative is an allowlist entry silently failing to
   cover half the v4 traffic depending on how the listening socket answered. */
const asV4Mapped = (groups) => {
    if (groups[0] !== 0 || groups[1] !== 0 || groups[2] !== 0 || groups[3] !== 0)
        return null;
    if (groups[4] !== 0 || groups[5] !== 0xffff)
        return null;
    return ((groups[6] & 0xffff) << 16) | (groups[7] & 0xffff);
};
/* Is `clientAddress` inside `entryCidr`? A bare address (no "/") is read as
   the single-host network - /32 for v4, /128 for v6 - which is what lets a
   plain client IP be compared directly against a stored CIDR. */
const matches = (clientAddress, entryCidr) => {
    const client = (0, exports.parseCidr)(clientAddress.includes('/') ? clientAddress : `${clientAddress}/32`);
    const network = (0, exports.parseCidr)(entryCidr);
    if (!client || !network)
        return false;
    if (client.family === network.family) {
        if (client.family === 'v4') {
            return v4Matches(client.address, network.address, network.prefix);
        }
        return v6Matches(client.address, network.address, network.prefix);
    }
    // Families differ. The one case worth reconciling is a v4 client reported in
    // v6-mapped notation against a plain v4 network entry - anything else (a
    // genuinely different address family) is correctly a non-match.
    if (client.family === 'v6' && network.family === 'v4') {
        const mapped = asV4Mapped(client.address);
        return mapped !== null && v4Matches(mapped, network.address, network.prefix);
    }
    return false;
};
exports.matches = matches;
/* What gets SAVED for a new entry: the prefix made explicit, /32 or /128,
   rather than left implicit. An admin who types "8.8.8.8" almost certainly
   means that one address, and writing the prefix out is what lets the stored
   list be read back later without re-deriving what a bare entry was supposed
   to mean. */
const canonicalizeCidr = (raw) => {
    const parsed = (0, exports.parseCidr)(raw);
    if (!parsed)
        return null;
    if (raw.trim().includes('/'))
        return raw.trim();
    return parsed.family === 'v4' ? `${raw.trim()}/32` : `${raw.trim()}/128`;
};
exports.canonicalizeCidr = canonicalizeCidr;
/* ----------------------------------------------------------- the decision */
const breakGlassIsOpen = (window, now) => {
    if (!window || window.active !== true)
        return false;
    const expires = Date.parse(window.expires_at);
    return Number.isFinite(expires) && expires > now.getTime();
};
const emptyList = () => ({ enabled: false, entries: [] });
/* The one function both sides call. `now` is a parameter rather than
   `new Date()` inside the function so this stays a pure function - which is
   what lets it be checked with fixed timestamps in a test rather than one that
   only fails at a particular minute of the day.

   PRECEDENCE: the block list is checked FIRST, and a match there wins
   outright, whatever the allow list says. This is the ordinary firewall
   convention (a DENY rule beats an ALLOW rule) and it is also the only
   reading that keeps "block" meaning what its name says: if an allow match
   could override a block match, ejecting one bad office network you had
   previously allow-listed would require remembering to also remove it from
   the allow list, and forgetting that step would silently readmit exactly the
   address the block was added to keep out. */
const evaluateIpAllowlist = (settings, clientIp, now) => {
    var _a, _b;
    const allow = (_a = settings === null || settings === void 0 ? void 0 : settings.allow) !== null && _a !== void 0 ? _a : emptyList();
    const block = (_b = settings === null || settings === void 0 ? void 0 : settings.block) !== null && _b !== void 0 ? _b : emptyList();
    if (!settings || (allow.enabled !== true && block.enabled !== true)) {
        return { outcome: 'not_enforced' };
    }
    if (breakGlassIsOpen(settings.break_glass, now))
        return { outcome: 'break_glass' };
    if (block.enabled === true) {
        const entries = Array.isArray(block.entries) ? block.entries : [];
        const matched = entries.find((entry) => (0, exports.matches)(clientIp, entry.cidr));
        if (matched)
            return { outcome: 'denied', by: 'block', matched };
    }
    if (allow.enabled === true) {
        const entries = Array.isArray(allow.entries) ? allow.entries : [];
        if (entries.length === 0)
            return { outcome: 'misconfigured_empty' };
        const matched = entries.find((entry) => (0, exports.matches)(clientIp, entry.cidr));
        return matched ? { outcome: 'allowed', matched } : { outcome: 'denied', by: 'allow' };
    }
    // Only the block list is on, and nothing in it matched this caller.
    return { outcome: 'allowed' };
};
exports.evaluateIpAllowlist = evaluateIpAllowlist;
/* A yes/no convenience over `evaluateIpAllowlist`, for a caller that only
   needs the boolean - a middleware guard mostly wants "let this through or
   not" and would otherwise re-derive the same switch over `outcome` at every
   call site. */
const isAllowed = (settings, clientIp, now) => {
    const decision = (0, exports.evaluateIpAllowlist)(settings, clientIp, now);
    return (decision.outcome === 'not_enforced' ||
        decision.outcome === 'break_glass' ||
        decision.outcome === 'allowed' ||
        decision.outcome === 'misconfigured_empty');
};
exports.isAllowed = isAllowed;
/* ------------------------------------------------------- reading old data */
const readEntries = (rawEntries) => (Array.isArray(rawEntries) ? rawEntries : [])
    .filter((entry) => entry && typeof entry.cidr === 'string' && (0, exports.isValidCidr)(entry.cidr))
    .map((entry, index) => ({
    id: typeof entry.id === 'string' && entry.id ? entry.id : `legacy-${index}`,
    cidr: entry.cidr.trim(),
    label: typeof entry.label === 'string' ? entry.label : '',
    added_at: typeof entry.added_at === 'string' ? entry.added_at : '',
    added_by_uuid: typeof entry.added_by_uuid === 'string' ? entry.added_by_uuid : undefined,
    added_by_name: typeof entry.added_by_name === 'string' ? entry.added_by_name : undefined,
}));
/* Three generations of stored shape, read in order:
 *
 *   1. Current: `{ allow: {enabled, entries}, block: {enabled, entries} }` -
 *      two independent lists, read straight through.
 *   2. One generation back, for the few hours this feature had a single
 *      `mode: 'allow'|'block'` switch instead of two lists: `{ enabled, mode,
 *      entries }`. Mapped onto whichever of the two lists `mode` named; the
 *      other starts empty and off.
 *   3. Original: `{ enabled, cidr_blocks: string[] }`, no label, allow-only
 *      (block did not exist yet). Mapped onto `allow`.
 *
 * Every one of these is read rather than discarded, so a company that
 * configured this at any point since it first shipped never has their list
 * silently wiped by a later rewrite of the storage shape. */
const migrateLegacyAllowlist = (stored) => {
    var _a, _b, _c, _d;
    const audit_log = Array.isArray(stored === null || stored === void 0 ? void 0 : stored.audit_log) ? stored.audit_log : [];
    const break_glass = (stored === null || stored === void 0 ? void 0 : stored.break_glass) && typeof stored.break_glass === 'object' ? stored.break_glass : null;
    // Generation 1: already in the current shape.
    if ((stored === null || stored === void 0 ? void 0 : stored.allow) || (stored === null || stored === void 0 ? void 0 : stored.block)) {
        return {
            allow: {
                enabled: ((_a = stored === null || stored === void 0 ? void 0 : stored.allow) === null || _a === void 0 ? void 0 : _a.enabled) === true,
                entries: readEntries((_b = stored === null || stored === void 0 ? void 0 : stored.allow) === null || _b === void 0 ? void 0 : _b.entries),
            },
            block: {
                enabled: ((_c = stored === null || stored === void 0 ? void 0 : stored.block) === null || _c === void 0 ? void 0 : _c.enabled) === true,
                entries: readEntries((_d = stored === null || stored === void 0 ? void 0 : stored.block) === null || _d === void 0 ? void 0 : _d.entries),
            },
            audit_log,
            break_glass,
        };
    }
    // Generation 2: one `enabled` + `mode` covering a single `entries` array.
    if (Array.isArray(stored === null || stored === void 0 ? void 0 : stored.entries)) {
        const entries = readEntries(stored.entries);
        const enabled = (stored === null || stored === void 0 ? void 0 : stored.enabled) === true;
        const isBlock = (stored === null || stored === void 0 ? void 0 : stored.mode) === 'block';
        return {
            allow: { enabled: enabled && !isBlock, entries: isBlock ? [] : entries },
            block: { enabled: enabled && isBlock, entries: isBlock ? entries : [] },
            audit_log,
            break_glass,
        };
    }
    // Generation 3: the original `cidr_blocks: string[]`, allow-only, no label.
    const legacyBlocks = Array.isArray(stored === null || stored === void 0 ? void 0 : stored.cidr_blocks)
        ? stored.cidr_blocks.filter((block) => typeof block === 'string' && (0, exports.isValidCidr)(block))
        : [];
    return {
        allow: {
            enabled: (stored === null || stored === void 0 ? void 0 : stored.enabled) === true,
            entries: legacyBlocks.map((cidr, index) => ({
                id: `legacy-${index}`,
                cidr,
                label: '',
                added_at: '',
            })),
        },
        block: emptyList(),
        audit_log: [],
        break_glass: null,
    };
};
exports.migrateLegacyAllowlist = migrateLegacyAllowlist;
/* Audit log kept short on purpose: this blob rides along on every save of
   every OTHER security setting on this page, and an unbounded list would make
   every unrelated save slower forever. The server-side table
   (`company_security_audit_log`, see `backend-patches/default-api/`) is the
   durable, unbounded record; this is a quick "what changed recently" view. */
exports.MAX_CLIENT_AUDIT_ENTRIES = 30;
const appendAudit = (log, entry) => [entry, ...log].slice(0, exports.MAX_CLIENT_AUDIT_ENTRIES);
exports.appendAudit = appendAudit;
