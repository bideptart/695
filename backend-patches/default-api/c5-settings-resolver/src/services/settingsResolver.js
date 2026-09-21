"use strict";
/* The server half of C5: the feature table, and the columns a lock has to cover.
 *
 * -----------------------------------------------------------------------------
 * THE LEAK THIS CLOSES, READ OUT OF THE RUNNING CODE
 *
 * `dist/middlewares/CompanyPolicyLock.js` on 181 (md5 90de325bd575…, mtime
 * 2026-09-17 13:53 UTC, read 21 September 2026) is wired onto BOTH the admin
 * path and the person's own path:
 *
 *   authRoute.js:104   POST /api/update-user-setting  -> ... CompanyPolicyLock ...
 *   userRoute.js:52    POST /api/user/update/:uuid?   -> ... CompanyPolicyLock ...
 *
 * So §10.4's "the lock leaks on two screens" is NOT a missing middleware. It is
 * this one line inside it:
 *
 *   const settingsFromRequest = (req) =>
 *       parseSettings(req.body?.settings ?? (req.body?.key === "settings" ? req.body.value : null));
 *
 * `POST /api/update-user-setting` takes `{ key, value }` for one of four
 * columns (AuthValidator.js:206-216: settings, notification_settings, greetings,
 * call_forwarding). The middleware understands exactly one of them. The two
 * personal screens named in §10.4 write the other two:
 *
 *   /settings/phone      key = "call_forwarding"   -> settingsFromRequest -> null -> next()
 *   /settings/greetings  key = "greetings"         -> settingsFromRequest -> null -> next()
 *
 * Both fall straight through the guard. COMPANY_POLICY_LOCK=enforce is set in
 * the live .env (line 74) and is honoured — on the one column the guard can see.
 *
 * -----------------------------------------------------------------------------
 * WHY IT MATTERS FOR OPENING HOURS SPECIFICALLY
 *
 * A person's closed-hours destination exists in TWO columns, and the switch
 * reads both: `settings.operational_hours.closed_hour_action` first, falling
 * back to `call_forwarding.incoming_calls.closed_hour_action`
 * (dialplan_service.py:2891-2892, read on 181, 21 Sep 2026). Preferences writes
 * the first and has been guarded since the guard existed. My Phone writes the
 * second. So a company that locks opening hours locks one of the two doors.
 *
 * -----------------------------------------------------------------------------
 * HOW THIS FIXES IT WITHOUT REWRITING THE COMPARISON
 *
 * `lockedFieldViolations` (helpers/companyRuleFlags.js:470) is correct and is
 * not touched. What it wants is a SETTINGS-SHAPED blob. So each non-settings
 * column is PROJECTED into that shape — incoming and stored through the same
 * projection — and handed to the comparison unchanged. One function, two
 * callers, no second opinion about what a lock means.
 *
 * Greeting slots are the exception and are handled separately, because they are
 * not POLICY_FIELDS rules at all: their flags live on the company's greetings
 * record and the switch reads `locked` off that block directly
 * (greeting_file_for, dialplan_service.py:3634).
 *
 * -----------------------------------------------------------------------------
 * NO I/O, NO EXPRESS, NO DATABASE. Plain CommonJS so it runs under node against
 * the real dist and can be tested without a server. The browser twin is
 * `src/lib/settings-features.ts` + `src/lib/settings-resolver.ts`, and
 * `tests/parity.test.cjs` beside this file pins the two together.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveSetting = exports.ruleFlags = exports.canonical = exports.greetingSlotViolations = exports.projectColumn = exports.readPath = exports.parseRecord = exports.GOVERNED_COLUMNS = exports.GREETING_SLOTS = exports.PERSON_PATHS = void 0;
/* ---- The feature table, server side ------------------------------------- */
/* Where each governed rule's value lands on a PERSON's record, per column.
 * This is the half `dist/services/policyRegistry.js` does not carry: the
 * registry says which LEVELS own a feature, and this says which of the person's
 * four columns can carry it. Transcribed from the browser's
 * src/lib/settings-features.ts, which is transcribed from the registry. */
exports.PERSON_PATHS = {
    voicemail: [
        { column: "settings", path: "voicemail_pin" },
        { column: "greetings", path: "voicemail" },
    ],
    recording: [{ column: "settings", path: "recording" }],
    transcription: [{ column: "settings", path: "transcription" }],
    ai_call_monitoring: [{ column: "settings", path: "ai_call_monitoring" }],
    display_number: [{ column: "settings", path: "display_number" }],
    business_hours: [
        { column: "settings", path: "operational_hours" },
        /* The second door. `closed_hour_action` is inside the office contract's
           allowed keys for `operational_hours` too (policyRegistry.js), so it is
           part of this feature at every level, not a separate rule. */
        { column: "call_forwarding", path: "incoming_calls.closed_hour_action" },
    ],
    regional: [{ column: "settings", path: "operational_hours.regional" }],
    role: [{ column: "settings", path: "role" }],
};
/* The four recordings. Each is written under BOTH the name the router reads and
   the short name 4,162 records already carry, so both spellings are projected
   or a save changes half of a locked slot. */
exports.GREETING_SLOTS = {
    welcome_greeting: ["welcome_greeting", "welcome"],
    on_hold_music: ["on_hold_music", "hold"],
    voicemail: ["voicemail"],
    ring_tone: ["ring_tone"],
};
/* Which columns this module can project at all. `notification_settings` is
   accepted by the endpoint and carries no governed rule, so it is deliberately
   absent: projecting it would produce an empty blob that the comparison would
   then have to special-case. */
exports.GOVERNED_COLUMNS = ["settings", "call_forwarding", "greetings"];
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const parseRecord = (value) => {
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return isPlainObject(parsed) ? parsed : null;
        }
        catch (error) {
            return null;
        }
    }
    return isPlainObject(value) ? value : null;
};
exports.parseRecord = parseRecord;
const readPath = (source, path) => path === ""
    ? source
    : String(path).split(".").reduce((value, key) => (value == null ? undefined : value[key]), source);
exports.readPath = readPath;
const UNSAFE = ["__proto__", "prototype", "constructor"];
const pathIsSafe = (path) => path === "" || String(path).split(".").every((part) => part !== "" && UNSAFE.indexOf(part) === -1);
const setPath = (target, path, value) => {
    const parts = String(path).split(".");
    let node = target;
    for (let i = 0; i < parts.length - 1; i += 1) {
        if (!isPlainObject(node[parts[i]]))
            node[parts[i]] = {};
        node = node[parts[i]];
    }
    node[parts[parts.length - 1]] = value;
};
/**
 * One of the person's columns, seen as a settings blob.
 *
 * Only the paths the feature table declares for THAT column are carried across,
 * and only when the record actually holds them. Everything else in the column
 * is invisible to the comparison, which is what keeps an honest save from being
 * refused because a screen rewrote some unrelated key.
 *
 * `settings` projects to itself: it already IS the shape.
 */
const projectColumn = (column, record) => {
    const parsed = (0, exports.parseRecord)(record);
    if (parsed === null)
        return null;
    if (column === "settings")
        return parsed;
    if (exports.GOVERNED_COLUMNS.indexOf(column) === -1)
        return null;
    const projected = {};
    let found = false;
    Object.keys(exports.PERSON_PATHS).forEach((field) => {
        exports.PERSON_PATHS[field].forEach((location) => {
            if (location.column !== column)
                return;
            if (!pathIsSafe(location.path))
                return;
            const value = (0, exports.readPath)(parsed, location.path);
            if (value === undefined)
                return;
            /* Re-hung under the field's own SETTINGS path, because that is what
               `lockedFieldViolations` reads. `ruleNodePath(field)` is that path
               and is exactly the settings-column entry in the table. */
            const settingsPath = (exports.PERSON_PATHS[field].find((l) => l.column === "settings") || {}).path;
            if (!settingsPath)
                return;
            setPath(projected, settingsPath, value);
            found = true;
        });
    });
    return found ? projected : null;
};
exports.projectColumn = projectColumn;
/**
 * Which greeting slots a save would change that the company has locked.
 *
 * Read the same way the switch reads it: `locked` on the company's own block
 * for that slot. `override: false` is the legacy spelling of the same lock and
 * is honoured too, because 4,162 person records and every company record
 * predating the flag split still carry only that.
 */
const greetingSlotViolations = (companyGreetings, storedGreetings, incomingGreetings) => {
    const company = (0, exports.parseRecord)(companyGreetings);
    const incoming = (0, exports.parseRecord)(incomingGreetings);
    if (company === null || incoming === null)
        return [];
    const stored = (0, exports.parseRecord)(storedGreetings) || {};
    const violations = [];
    Object.keys(exports.GREETING_SLOTS).forEach((slot) => {
        const block = company[slot];
        if (!isPlainObject(block))
            return;
        const locked = block.locked === true || (block.locked === undefined && block.override === false);
        if (!locked)
            return;
        const changed = exports.GREETING_SLOTS[slot].some((name) => {
            if (!Object.prototype.hasOwnProperty.call(incoming, name))
                return false;
            return (0, exports.canonical)(materialGreeting(incoming[name])) !== (0, exports.canonical)(materialGreeting(stored[name]));
        });
        if (changed)
            violations.push(slot);
    });
    return violations;
};
exports.greetingSlotViolations = greetingSlotViolations;
/* The parts of a greeting block that decide what plays. `override` is a rule
   flag describing the COMPANY's instruction, never the person's choice, so a
   person's blob echoing it back must not read as a change. */
const materialGreeting = (block) => {
    if (!isPlainObject(block))
        return block === undefined ? undefined : block;
    return {
        enabled: block.enabled === true,
        value: block.value === undefined ? null : block.value,
        uuid: block.uuid === undefined ? null : block.uuid,
    };
};
/* Key-order-independent, so two blobs that differ only in how a form rebuilt
   them are equal. The same trick `companyRuleFlags.canonical` uses. */
const canonical = (value) => {
    if (value === undefined)
        return " undefined";
    if (value === null || typeof value !== "object")
        return JSON.stringify(value);
    if (Array.isArray(value))
        return `[${value.map(exports.canonical).join(",")}]`;
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${(0, exports.canonical)(value[key])}`).join(",")}}`;
};
exports.canonical = canonical;
/* ---- The resolver twin -------------------------------------------------- */
const ruleFlags = (node) => {
    const obj = isPlainObject(node) ? node : {};
    const apply = obj.apply;
    const locked = obj.locked;
    const legacy = obj.override;
    let fallbackApply = false;
    let fallbackLocked = false;
    if (legacy === true)
        fallbackApply = true;
    else if (legacy === false)
        fallbackLocked = true;
    return {
        apply: typeof apply === "boolean" ? apply : fallbackApply,
        locked: typeof locked === "boolean" ? locked : fallbackLocked,
    };
};
exports.ruleFlags = ruleFlags;
const resolveSetting = ({ key, company = null, office = null, person = null, lockable = true, }) => {
    const path = (exports.PERSON_PATHS[key] && (exports.PERSON_PATHS[key].find((l) => l.column === "settings") || {}).path) || key;
    const companyNode = company == null ? undefined : (0, exports.readPath)(company, path);
    const officeNode = office == null ? undefined : (0, exports.readPath)(office, path);
    const personNode = person == null ? undefined : (0, exports.readPath)(person, path);
    const companyFlags = (0, exports.ruleFlags)(companyNode);
    const officeFlags = (0, exports.ruleFlags)(officeNode);
    let value;
    let source = "default";
    let lockedAt = null;
    if (companyFlags.apply && companyNode !== undefined) {
        value = companyNode;
        source = "company";
    }
    if (companyFlags.locked) {
        lockedAt = "company";
        if (source === "default" && personNode !== undefined) {
            value = personNode;
            source = "person";
        }
    }
    else {
        if (officeFlags.apply && officeNode !== undefined) {
            value = officeNode;
            source = "office";
        }
        if (officeFlags.locked) {
            lockedAt = "office";
            if (source === "default" && personNode !== undefined) {
                value = personNode;
                source = "person";
            }
        }
        else if (personNode !== undefined) {
            value = personNode;
            source = "person";
        }
    }
    if (!lockable)
        lockedAt = null;
    return {
        key,
        value: value === undefined ? null : value,
        source,
        locked: lockedAt !== null,
        lockedAt,
        editable: lockedAt === null,
        freezesOwnValue: lockedAt !== null && source === "person" && personNode !== undefined,
    };
};
exports.resolveSetting = resolveSetting;
