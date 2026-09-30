"use strict";
/* The extension namespace of one company: pool, office prefix, person.
 *
 * WHAT THIS IS FOR
 *
 * An extension is the short number people dial inside a business. Today they are
 * typed in by hand when a person is added. Nothing checks that the number is
 * free, nothing stops two offices handing out the same one, and nothing stops
 * somebody being given 911.
 *
 * C12 makes it a namespace with three levels: the COMPANY owns a pool (a first
 * and last number), each OFFICE takes a prefix inside that pool, and a PERSON or
 * a ROOM phone gets one number out of their office's slice.
 *
 * WHAT SHARES THE NAMESPACE, AND WHY THE CHECK CANNOT BE PER-TABLE
 *
 * Four different records carry an extension and they live in four places:
 *   users.extension              a person          central MySQL, INTEGER
 *   sip_devices.sip_username     a room phone      central MySQL, "<ext>_p<n>"
 *   ring_groups.extension        a department      the company's own tenant DB
 *   queues.extension             a contact centre  MongoDB
 * They are one namespace and no single table can see all of it, so the caller
 * gathers the holders and this module decides. That is also why a refusal names
 * WHO holds the number: an admin told "already in use" with no name has to go
 * and look through four screens.
 *
 * VERIFIED ON 181 (live, read-only, 21 Sep 2026)
 *   - `users` has NO unique index on (company_uuid, extension). The Sequelize
 *     model declares one (src/models/User.ts:269) but the live table carries
 *     only PRIMARY, uuid and a non-unique company_uuid. So the database is not
 *     the backstop anybody assumed it was.
 *   - There are 0 duplicate (company_uuid, extension) pairs live today, so the
 *     index can be added without a repair first. The dry-run report in
 *     backend-patches/default-api/c12-extension-pool/ is what proves that again
 *     on the day of the migration.
 *
 * RESERVED CODES — where the list comes from, honestly
 *
 * The emergency numbers below are the ones the owner's brief names. The FEATURE
 * codes were read off the live switch, not invented: `*97` is the only star code
 * in /opt/fs-xml-api-1.2.5/dialplan_service.py on 181 (VOICEMAIL_CODE, line 41),
 * and /etc/freeswitch/dialplan carries no star-code extension at all. So the
 * feature-code list is one entry long and `FEATURE_CODES` is the single place to
 * grow it when the switch grows one.
 *
 * No React, no I/O. tests/extension-pool-test.cjs proves it.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.reservedInUse = exports.duplicateExtensions = exports.nextFreeExtension = exports.checkExtension = exports.findHolder = exports.findPrefixOverlaps = exports.officeRange = exports.isInPool = exports.hasPool = exports.isReservedExtension = exports.hasExtensionShape = exports.normaliseExtension = exports.MAX_EXTENSION_LENGTH = exports.MIN_EXTENSION_LENGTH = exports.FEATURE_CODES = exports.EMERGENCY_CODES = void 0;
/** Emergency and service numbers a person may never be given. */
exports.EMERGENCY_CODES = ['911', '112', '999', '988', '000', '0'];
/** Star codes the switch answers itself. Read off 181, see the header. */
exports.FEATURE_CODES = ['*97'];
/** Extensions are 3 to 6 digits. `users.extension` is VARCHAR(6) live. */
exports.MIN_EXTENSION_LENGTH = 3;
exports.MAX_EXTENSION_LENGTH = 6;
const HOLDER_WORD = {
    person: 'the person',
    room: 'the room phone',
    department: 'the department',
    contact_centre: 'the contact centre',
};
const normaliseExtension = (value) => String(value !== null && value !== void 0 ? value : '').trim();
exports.normaliseExtension = normaliseExtension;
/** Digits only, and inside the length the column can hold. */
const hasExtensionShape = (value) => {
    const text = (0, exports.normaliseExtension)(value);
    if (!/^[0-9]+$/.test(text))
        return false;
    return text.length >= exports.MIN_EXTENSION_LENGTH && text.length <= exports.MAX_EXTENSION_LENGTH;
};
exports.hasExtensionShape = hasExtensionShape;
/**
 * Refused because the switch or the emergency services already answer it.
 *
 * An exact match is obvious. The prefix rule is the one that catches people out:
 * where 911 is dialled, 9110 can never be reached, because the switch matches
 * the emergency rule first and dials for help. So an extension that BEGINS with
 * an emergency code is refused too.
 */
const isReservedExtension = (value) => {
    const text = (0, exports.normaliseExtension)(value);
    if (!text)
        return false;
    if (exports.FEATURE_CODES.includes(text))
        return true;
    return exports.EMERGENCY_CODES.some((code) => text === code || text.startsWith(code));
};
exports.isReservedExtension = isReservedExtension;
/* ---- The pool and the office slices -------------------------------------- */
const hasPool = (pool) => !!pool && (0, exports.hasExtensionShape)(pool.start) && (0, exports.hasExtensionShape)(pool.end)
    && Number(pool.start) <= Number(pool.end);
exports.hasPool = hasPool;
const isInPool = (value, pool) => {
    if (!(0, exports.hasPool)(pool))
        return true; // No pool set means the pool refuses nothing.
    const n = Number((0, exports.normaliseExtension)(value));
    return n >= Number(pool.start) && n <= Number(pool.end);
};
exports.isInPool = isInPool;
/**
 * The first and last number an office may hand out.
 *
 * An explicit range_start/range_end is used as given. Otherwise a prefix derives
 * one: prefix "20" over a 4-digit pool covers 2000–2099. The pool's own length
 * is what decides how many digits follow the prefix, so a company on 3-digit
 * extensions and a company on 5-digit extensions both work without a setting.
 */
const officeRange = (office, pool) => {
    const start = (0, exports.normaliseExtension)(office.range_start);
    const end = (0, exports.normaliseExtension)(office.range_end);
    if ((0, exports.hasExtensionShape)(start) && (0, exports.hasExtensionShape)(end) && Number(start) <= Number(end)) {
        return { start, end };
    }
    const prefix = (0, exports.normaliseExtension)(office.prefix);
    if (!prefix || !/^[0-9]+$/.test(prefix))
        return null;
    const width = (0, exports.hasPool)(pool) ? String(pool.start).length : exports.MIN_EXTENSION_LENGTH + 1;
    const tail = width - prefix.length;
    if (tail <= 0)
        return null;
    return { start: prefix + '0'.repeat(tail), end: prefix + '9'.repeat(tail) };
};
exports.officeRange = officeRange;
/**
 * Two offices whose slices touch. Returned as pairs so the screen can name both
 * ends: "Mumbai 2000–2099 overlaps Delhi 2050–2149" is actionable, "overlap" is
 * not. An office with no prefix and no range is skipped, not treated as 0–0.
 */
const findPrefixOverlaps = (offices, pool) => {
    const ranged = offices
        .map((office) => ({ office, range: (0, exports.officeRange)(office, pool) }))
        .filter((entry) => entry.range);
    const out = [];
    for (let i = 0; i < ranged.length; i += 1) {
        for (let j = i + 1; j < ranged.length; j += 1) {
            const a = ranged[i];
            const b = ranged[j];
            if (a.office.site_uuid === b.office.site_uuid)
                continue;
            if (Number(a.range.start) > Number(b.range.end))
                continue;
            if (Number(b.range.start) > Number(a.range.end))
                continue;
            out.push({
                a: a.office,
                b: b.office,
                message: `${a.office.name} (${a.range.start}–${a.range.end}) overlaps `
                    + `${b.office.name} (${b.range.start}–${b.range.end}).`,
            });
        }
    }
    return out;
};
exports.findPrefixOverlaps = findPrefixOverlaps;
const findHolder = (extension, holders, ignoreUuid) => {
    const wanted = (0, exports.normaliseExtension)(extension);
    if (!wanted)
        return undefined;
    return holders.find((holder) => (0, exports.normaliseExtension)(holder.extension) === wanted
        && (!ignoreUuid || holder.uuid !== ignoreUuid));
};
exports.findHolder = findHolder;
/**
 * May this extension be given out? One answer, with the reason in words an
 * admin can act on.
 *
 * The order matters. Shape and reserved first, because they are true whatever
 * the company has configured. Then the pool, then the office slice, and only
 * then the search for a holder — so an admin who types 911 is told why, not
 * told it is free.
 */
const checkExtension = (input) => {
    const extension = (0, exports.normaliseExtension)(input.extension);
    if (!(0, exports.hasExtensionShape)(extension)) {
        return {
            ok: false,
            code: 'SHAPE',
            message: `An extension is ${exports.MIN_EXTENSION_LENGTH} to ${exports.MAX_EXTENSION_LENGTH} digits, `
                + 'numbers only.',
        };
    }
    if ((0, exports.isReservedExtension)(extension)) {
        return {
            ok: false,
            code: 'RESERVED',
            message: `${extension} cannot be used. It clashes with an emergency or service `
                + 'number the phone system answers itself.',
        };
    }
    if (!(0, exports.isInPool)(extension, input.pool)) {
        return {
            ok: false,
            code: 'OUTSIDE_POOL',
            message: `${extension} is outside this company's extension range `
                + `(${input.pool.start}–${input.pool.end}).`,
        };
    }
    const office = (input.offices || []).find((entry) => entry.site_uuid === input.site_uuid);
    if (office) {
        const range = (0, exports.officeRange)(office, input.pool);
        if (range && (Number(extension) < Number(range.start) || Number(extension) > Number(range.end))) {
            return {
                ok: false,
                code: 'OUTSIDE_OFFICE_RANGE',
                message: `${extension} is outside ${office.name}'s range (${range.start}–${range.end}).`,
            };
        }
    }
    const holder = (0, exports.findHolder)(extension, input.holders, input.ignore_uuid);
    if (holder) {
        return {
            ok: false,
            code: 'IN_USE',
            holder,
            message: `${extension} is already used by ${HOLDER_WORD[holder.kind]} ${holder.name}.`,
        };
    }
    return { ok: true };
};
exports.checkExtension = checkExtension;
/**
 * The next number this office can hand out, or null when its slice is full.
 *
 * Walks upwards from the office's first number. Reserved codes and numbers
 * already held are skipped, so the suggestion is one the save will accept — a
 * suggestion that is then refused is worse than no suggestion.
 */
const nextFreeExtension = (input) => {
    const office = (input.offices || []).find((entry) => entry.site_uuid === input.site_uuid);
    const range = office ? (0, exports.officeRange)(office, input.pool) : null;
    const from = range ? range.start : ((0, exports.hasPool)(input.pool) ? input.pool.start : null);
    const to = range ? range.end : ((0, exports.hasPool)(input.pool) ? input.pool.end : null);
    if (!from || !to)
        return null;
    const width = String(from).length;
    const taken = new Set(input.holders.map((holder) => (0, exports.normaliseExtension)(holder.extension)));
    for (let n = Number(from); n <= Number(to); n += 1) {
        const candidate = String(n).padStart(width, '0');
        if (taken.has(candidate))
            continue;
        if ((0, exports.isReservedExtension)(candidate))
            continue;
        return candidate;
    }
    return null;
};
exports.nextFreeExtension = nextFreeExtension;
/**
 * Every extension held more than once, for the read-only report that runs
 * before the unique index is added. It never proposes a winner: deciding which
 * of two people keeps 2001 is a business decision, and a script that picks one
 * is a script that silently changes somebody's phone.
 */
const duplicateExtensions = (holders) => {
    const byExtension = new Map();
    holders.forEach((holder) => {
        const extension = (0, exports.normaliseExtension)(holder.extension);
        if (!extension)
            return;
        const list = byExtension.get(extension) || [];
        list.push(holder);
        byExtension.set(extension, list);
    });
    return Array.from(byExtension.entries())
        .filter(([, list]) => list.length > 1)
        .map(([extension, list]) => ({ extension, holders: list }))
        .sort((a, b) => a.extension.localeCompare(b.extension));
};
exports.duplicateExtensions = duplicateExtensions;
/** Holders sitting on a reserved code today. Reported, never changed. */
const reservedInUse = (holders) => holders.filter((holder) => (0, exports.isReservedExtension)(holder.extension));
exports.reservedInUse = reservedInUse;
