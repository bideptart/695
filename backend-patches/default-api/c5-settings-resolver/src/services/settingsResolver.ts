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

/* ---- The feature table, server side ------------------------------------- */

/* Where each governed rule's value lands on a PERSON's record, per column.
 * This is the half `dist/services/policyRegistry.js` does not carry: the
 * registry says which LEVELS own a feature, and this says which of the person's
 * four columns can carry it. Transcribed from the browser's
 * src/lib/settings-features.ts, which is transcribed from the registry. */
export interface PersonPath {
    /** The person's record column this home lives in. */
    column: string;
    /** Dotted path inside that column. "" is the whole column. */
    path: string;
    /** Where it belongs in the SETTINGS shape, or null when it is not projected. */
    settingsPath: string | null;
    /** material = projected and compared by lockedFieldViolations;
        leaf = compared raw, because no material reader reads it;
        slot = a greeting recording, compared by greetingSlotViolations. */
    compare: "material" | "leaf" | "slot";
}

const inSettings = (path: string): PersonPath => ({
    column: "settings",
    path,
    settingsPath: path,
    compare: "material",
});

export const PERSON_PATHS: Record<string, PersonPath[]> = {
    voicemail: [
        inSettings("voicemail_pin"),
        /* The recording, not the PIN. Projecting it would land the greeting's
           `value` on `settings.voicemail_pin.value` and read as a changed PIN. */
        { column: "greetings", path: "voicemail", settingsPath: null, compare: "slot" },
    ],
    recording: [inSettings("recording")],
    transcription: [inSettings("transcription")],
    ai_call_monitoring: [inSettings("ai_call_monitoring")],
    /* Three homes. One save from My Phone writes the `call_forwarding` column
       AND `users.caller_id` (AuthController.js:4080-4095 on 181), and
       `materialDisplayNumber` reads neither, so both are compared as leaves. */
    display_number: [
        inSettings("display_number"),
        {
            column: "call_forwarding",
            path: "outgoing_calls.default_caller_id",
            settingsPath: null,
            compare: "leaf",
        },
        { column: "caller_id", path: "", settingsPath: null, compare: "leaf" },
    ],
    business_hours: [
        inSettings("operational_hours"),
        /* The second door, hung at its FULL settings path. `closed_hour_action`
           is inside the office contract's allowed keys for `operational_hours`
           too (policyRegistry.js), so it is part of this feature at every level.
           Hanging it at `operational_hours` instead made `materialBusinessHours`
           read the destination's type as the HOURS type and lose the rest. */
        {
            column: "call_forwarding",
            path: "incoming_calls.closed_hour_action",
            settingsPath: "operational_hours.closed_hour_action",
            compare: "material",
        },
    ],
    regional: [inSettings("operational_hours.regional")],
    role: [inSettings("role")],
};

/* The four recordings. Each is written under BOTH the name the router reads and
   the short name 4,162 records already carry, so both spellings are projected
   or a save changes half of a locked slot. */
/* WHICH LEVELS MAY GOVERN EACH FEATURE, and whether a lock may reach it.
 *
 * RE-AUDIT R-5. The apply-scope endpoint has to refuse a feature key that the
 * level it is running at may not govern, and it cannot ask the browser. The
 * browser's `SETTING_FEATURES[key].levels` and `isLockable(key)` are the
 * authority; these are the same answers, and `…/tests/parity.test.cjs` pins
 * every row against the real table so a divergence fails the gate rather than
 * reaching a customer.
 *
 * `international_calling` is the reason this exists: one level, the person's,
 * and the switch reads it there. A company push may never claim it.
 */
export const FEATURE_LEVELS: Record<string, string[]> = {
    voicemail: ["company", "office", "person"],
    recording: ["company", "office", "person"],
    transcription: ["company", "office", "person"],
    ai_call_monitoring: ["company", "office", "person"],
    display_number: ["company", "office", "person"],
    business_hours: ["company", "office", "person"],
    regional: ["company", "person"],
    role: ["company", "person"],
    international_calling: ["person"],
    voicemail_pin_policy: ["company", "office"],
    voicemail_to_email: ["company", "office", "person"],
    voicemail_to_text: ["company", "office", "person"],
    voicemail_retention: ["company", "office", "person"],
};

/* The one feature a lock may not reach. Listed as the exception rather than
   repeated on every row, and pinned against the table the same way. */
export const NOT_LOCKABLE: string[] = ["international_calling"];

/* Governed BY that level, AND reachable by a lock. Both halves matter: a
   push at a level that does not govern the feature is a 422, and so is a push
   of a feature no lock may hold. */
export const isLockableAt = (feature: string, level: string): boolean => {
    if (!Object.prototype.hasOwnProperty.call(FEATURE_LEVELS, feature)) return false;
    if (NOT_LOCKABLE.indexOf(feature) !== -1) return false;
    return FEATURE_LEVELS[feature].indexOf(level) !== -1;
};

export const GREETING_SLOTS: Record<string, string[]> = {
    welcome_greeting: ["welcome_greeting", "welcome"],
    on_hold_music: ["on_hold_music", "hold"],
    voicemail: ["voicemail"],
    ring_tone: ["ring_tone"],
};

/* Which columns this module can project at all. `notification_settings` is
   accepted by the endpoint and carries no governed rule, so it is deliberately
   absent: projecting it would produce an empty blob that the comparison would
   then have to special-case. */
export const GOVERNED_COLUMNS: string[] = ["settings", "call_forwarding", "greetings", "caller_id"];

const isPlainObject = (value: any): value is Record<string, any> => !!value && typeof value === "object" && !Array.isArray(value);

/** One column a request is writing, and what it is writing there. */
export interface GovernedColumnWrite {
    column: string;
    value: any;
}

/**
 * EVERY governed column a request is writing.
 *
 * Two endpoints write a person's record and they do it in two different shapes:
 *
 *   POST /api/update-user-setting   { key, value }  — one named column
 *   POST /api/user/update/:uuid?    plain body fields — `settings`, `greetings`,
 *                                   `call_forwarding` and `caller_id` all at once
 *                                   (UserController.js:1470 on 181)
 *
 * The guard used to resolve ONE column and judge the whole body on it. On the
 * second route that column came back null and the request was waved through;
 * when a body carried `settings` AND `call_forwarding`, the column resolved to
 * `settings` and the forwarding half was never looked at. Both are answered by
 * returning every governed column present and judging each of them.
 */
export const governedColumnsInRequest = (body: unknown): GovernedColumnWrite[] => {
    if (!isPlainObject(body)) return [];

    const key = String(body.key || "").trim();
    if (key && GOVERNED_COLUMNS.indexOf(key) !== -1 && body.settings === undefined) {
        return [{ column: key, value: body.value }];
    }

    return GOVERNED_COLUMNS.filter((column) => body[column] !== undefined).map((column) => ({
        column,
        value: body[column],
    }));
};

export const parseRecord = (value: unknown): Record<string, any> | null => {
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return isPlainObject(parsed) ? parsed : null;
        } catch (error) {
            return null;
        }
    }
    return isPlainObject(value) ? value : null;
};

export const readPath = (source: any, path: string): any =>
    path === ""
        ? source
        : String(path).split(".").reduce((value, key) => (value == null ? undefined : value[key]), source);

const UNSAFE = ["__proto__", "prototype", "constructor"];
const pathIsSafe = (path: string): boolean =>
    path === "" || String(path).split(".").every((part) => part !== "" && UNSAFE.indexOf(part) === -1);

const setPath = (target: any, path: string, value: any): void => {
    const parts = String(path).split(".");
    let node = target;
    for (let i = 0; i < parts.length - 1; i += 1) {
        if (!isPlainObject(node[parts[i]])) node[parts[i]] = {};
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
export const projectColumn = (column: string, record: unknown): Record<string, any> | null => {
    const parsed = parseRecord(record);
    if (parsed === null) return null;
    if (column === "settings") return parsed;
    if (GOVERNED_COLUMNS.indexOf(column) === -1) return null;

    const projected = {};
    let found = false;
    Object.keys(PERSON_PATHS).forEach((field) => {
        PERSON_PATHS[field].forEach((location) => {
            if (location.column !== column) return;
            if (location.compare !== "material") return;
            if (!location.settingsPath) return;
            if (!pathIsSafe(location.path) || !pathIsSafe(location.settingsPath)) return;
            const value = readPath(parsed, location.path);
            if (value === undefined) return;
            /* Re-hung at the location's OWN settings path, not at the feature's
               settings root. `materialBusinessHours` reads
               `operational_hours.closed_hour_action`; a node hung one level up
               was read as the hours type and the week schedule, so only a change
               of destination TYPE was ever seen as a change. */
            setPath(projected, location.settingsPath, value);
            found = true;
        });
    });
    return found ? projected : null;
};

/* The value a leaf home holds, for the columns that are not JSON records.
   `caller_id` is a plain string column, so "the whole column" is the value. */
const readLeaf = (record: unknown, path: string): any => {
    if (path === "") return record === undefined ? undefined : record;
    const parsed = parseRecord(record);
    if (parsed === null) return undefined;
    return readPath(parsed, path);
};

/* A caller id compared the way a phone number is the same phone number: the
   digits, with a leading + if there is one, and nothing else. `sanitizeNumber`
   on 181 strips spaces and punctuation before writing, so two spellings of one
   number must not read as a change and refuse an honest save. */
const materialLeaf = (value: any): string => {
    if (value === undefined || value === null) return "";
    if (typeof value === "object") return canonical(value);
    return String(value).trim().replace(/[^\d+]/g, "");
};

/**
 * Locked features whose LEAF homes a save would change.
 *
 * The counterpart to `lockedFieldViolations` for the homes no material reader
 * reads. `lockedFields` is the list of features the company or office has
 * locked — the caller asks its own policy service for it, exactly as it does
 * for the settings comparison, so there is no second opinion about what a lock
 * is.
 */
export const leafViolations = (
    lockedFields: string[],
    column: string,
    storedRecord: unknown,
    incomingRecord: unknown,
): string[] => {
    if (!Array.isArray(lockedFields) || lockedFields.length === 0) return [];
    if (incomingRecord === undefined) return [];

    const violations: string[] = [];
    lockedFields.forEach((field) => {
        const locations = PERSON_PATHS[field];
        if (!locations) return;
        locations.forEach((location) => {
            if (location.column !== column) return;
            if (location.compare !== "leaf") return;
            if (!pathIsSafe(location.path)) return;
            const incoming = readLeaf(incomingRecord, location.path);
            /* A save that carries nothing for this home is not a change to it —
               the update path only touches what it is sent. */
            if (incoming === undefined) return;
            const stored = readLeaf(storedRecord, location.path);
            if (materialLeaf(stored) === materialLeaf(incoming)) return;
            if (violations.indexOf(field) === -1) violations.push(field);
        });
    });
    return violations;
};

/**
 * Which greeting slots a save would change that the company has locked.
 *
 * Read the same way the switch reads it: `locked` on the company's own block
 * for that slot. `override: false` is the legacy spelling of the same lock and
 * is honoured too, because 4,162 person records and every company record
 * predating the flag split still carry only that.
 */
export const greetingSlotViolations = (
    companyGreetings: unknown,
    storedGreetings: unknown,
    incomingGreetings: unknown,
): string[] => {
    const company = parseRecord(companyGreetings);
    const incoming = parseRecord(incomingGreetings);
    if (company === null || incoming === null) return [];
    const stored = parseRecord(storedGreetings) || {};

    const violations: string[] = [];
    Object.keys(GREETING_SLOTS).forEach((slot) => {
        const block = company[slot];
        if (!isPlainObject(block)) return;
        const locked = block.locked === true || (block.locked === undefined && block.override === false);
        if (!locked) return;

        const changed = GREETING_SLOTS[slot].some((name) => {
            if (!Object.prototype.hasOwnProperty.call(incoming, name)) return false;
            return canonical(materialGreeting(incoming[name])) !== canonical(materialGreeting(stored[name]));
        });
        if (changed) violations.push(slot);
    });
    return violations;
};

/* The parts of a greeting block that decide what plays. `override` is a rule
   flag describing the COMPANY's instruction, never the person's choice, so a
   person's blob echoing it back must not read as a change. */
const materialGreeting = (block: any): any => {
    if (!isPlainObject(block)) return block === undefined ? undefined : block;
    return {
        enabled: block.enabled === true,
        value: block.value === undefined ? null : block.value,
        uuid: block.uuid === undefined ? null : block.uuid,
    };
};

/* Key-order-independent, so two blobs that differ only in how a form rebuilt
   them are equal. The same trick `companyRuleFlags.canonical` uses. */
export const canonical = (value: any): string => {
    if (value === undefined) return "\u0000undefined";
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
};

/**
 * The features a settings blob locks, by name.
 *
 * Read through `ruleFlags` below, which is the same reading of apply/locked/
 * legacy-override that `readRuleFlags` does on 181. The middleware needs this
 * because `lockedViolations` answers "what changed" and the leaf comparison
 * needs "what is locked" before it can ask.
 */
export const lockedFieldsIn = (companySettings: unknown): string[] => {
    const parsed = parseRecord(companySettings);
    if (parsed === null) return [];
    return Object.keys(PERSON_PATHS).filter((field) => {
        const path = (PERSON_PATHS[field].find((l) => l.column === "settings") || {}).path;
        return path ? ruleFlags(readPath(parsed, path)).locked : false;
    });
};

/* ---- The resolver twin -------------------------------------------------- */

/* The three flag keys describe the RULE, never a person. `stripRuleFlags` on
   181 (companyRuleFlags.js:194) exists for exactly this and says so in its own
   comment; the resolver was handing a company node to screens with them still
   attached, so a screen rendering the effective value round-tripped the
   company's `apply` and `locked` onto the person's own record. */
const RULE_FLAG_KEYS = ["apply", "locked", "override"];

export const stripRuleFlags = (value: any): any => {
    if (Array.isArray(value)) return value.map(stripRuleFlags);
    if (!isPlainObject(value)) return value;
    const out: Record<string, any> = {};
    Object.keys(value).forEach((key) => {
        if (RULE_FLAG_KEYS.indexOf(key) !== -1) return;
        out[key] = stripRuleFlags(value[key]);
    });
    return out;
};

export const ruleFlags = (node: unknown): { apply: boolean; locked: boolean } => {
    const obj = isPlainObject(node) ? node : {};
    const apply = obj.apply;
    const locked = obj.locked;
    const legacy = obj.override;
    let fallbackApply = false;
    let fallbackLocked = false;
    if (legacy === true) fallbackApply = true;
    else if (legacy === false) fallbackLocked = true;
    return {
        apply: typeof apply === "boolean" ? apply : fallbackApply,
        locked: typeof locked === "boolean" ? locked : fallbackLocked,
    };
};

/**
 * The same answer the browser's `resolveSetting` gives, in the same shape.
 *
 * Transcribed from `resolve_policy_node` (dialplan_service.py:1958) and
 * `resolveSettingsHierarchy` (settingsHierarchy.js), like every other copy of
 * this cascade on the platform. It is here so the SERVER can answer "which
 * level decided this, and may this person change it" without the browser being
 * the only thing that knows — and so `tests/parity.test.cjs` has two
 * implementations to compare rather than one to trust.
 *
 * `company`, `office` and `person` are settings-shaped blobs. Levels a feature
 * may not live at must be passed as null by the caller, exactly as the browser
 * twin does from the feature table.
 */
export interface ServerResolveInput {
    key: string;
    company?: any;
    office?: any;
    person?: any;
    lockable?: boolean;
}

export interface ServerResolved {
    key: string;
    value: any;
    source: "company" | "office" | "person" | "default";
    locked: boolean;
    lockedAt: "company" | "office" | null;
    editable: boolean;
    freezesOwnValue: boolean;
}

export const resolveSetting = ({
    key,
    company = null,
    office = null,
    person = null,
    lockable = true,
}: ServerResolveInput): ServerResolved => {
    const path = (PERSON_PATHS[key] && (PERSON_PATHS[key].find((l) => l.column === "settings") || {}).path) || key;

    const companyNode = company == null ? undefined : readPath(company, path);
    const officeNode = office == null ? undefined : readPath(office, path);
    const personNode = person == null ? undefined : readPath(person, path);

    const companyFlags = ruleFlags(companyNode);
    const officeFlags = ruleFlags(officeNode);

    /* A node stored as `null` is not a choice. The JSON columns come back with
       nulls where a screen once wrote one, and reading that as "the person set
       this" makes the source tag say "Set by you" to somebody who set nothing —
       and, under a valueless lock, adds "your own setting is still what runs"
       about a value that does not exist. An explicit `false` IS a choice and is
       untouched by this. The company side was already read this way. */
    const personHasValue = personNode !== undefined && personNode !== null;
    const companyHasValue = companyNode !== undefined && companyNode !== null;
    const officeHasValue = officeNode !== undefined && officeNode !== null;

    let value: any;
    let source: ServerResolved["source"] = "default";
    let lockedAt: ServerResolved["lockedAt"] = null;

    if (companyFlags.apply && companyHasValue) {
        value = companyNode;
        source = "company";
    }

    if (companyFlags.locked) {
        lockedAt = "company";
    } else {
        if (officeFlags.apply && officeHasValue) {
            value = officeNode;
            source = "office";
        }
        if (officeFlags.locked) {
            lockedAt = "office";
        } else if (personHasValue) {
            value = personNode;
            source = "person";
        }
    }

    /* A LOCK ASSERTS NO VALUE (§3.2). When the level that locked did not itself
       apply a value, the person's own value stands and is frozen — whatever a
       level ABOVE the lock has applied as a default. Only a person with no value
       of their own falls through to that default.
       This is the office branch the audit found wrong: an office lock with no
       office value was moving a person off their own value onto the company's,
       because the old test was "has anything been applied at all" rather than
       "did the locking level assert a value". The company branch answered
       correctly by accident, since nothing else can have run by then; written
       once here, it answers correctly on purpose at both levels. */
    if (lockedAt !== null && source !== lockedAt && personHasValue) {
        value = personNode;
        source = "person";
    }

    if (!lockable) lockedAt = null;

    return {
        key,
        /* D-7: the company's own `apply`/`locked` never travel to a screen. */
        value: value === undefined ? null : stripRuleFlags(value),
        source,
        locked: lockedAt !== null,
        lockedAt,
        editable: lockedAt === null,
        freezesOwnValue: lockedAt !== null && source === "person" && personHasValue,
    };
};

