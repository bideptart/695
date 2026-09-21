"use strict";
/* Retention, per mailbox — company -> office -> department/contact centre ->
 * person, with a legal hold that beats every level.
 *
 * Installed at dist/services/voicemailRetentionRules.js. A new file: nothing
 * existing requires it until `RetentionSweepService.js` is patched to.
 *
 * -----------------------------------------------------------------------------
 * WHAT THE SWEEP DOES TODAY (read on 181, 21 September 2026,
 * md5 a5a6899d99ba40c902a0b7999b9c4db6)
 *
 *   readCompanyPolicies   :116  one row per company, `company_policies`
 *   retentionRuleFrom     :90   `data_retention[kind].mode` / `.days`
 *   cutoffFor             :106  one cutoff for the whole company
 *   sweepCompany          :207  one SELECT, no mailbox in it at all
 *   legalHoldFor          :136  one hold for the whole company
 *
 * So the rule and the hold are both company-wide. §9.4: "Today a company cannot
 * say 'the contact centre keeps messages for a year, everyone else for thirty
 * days.'"
 *
 * -----------------------------------------------------------------------------
 * THE SHAPE OF THE FIX, AND WHY IT IS A SNAPSHOT
 *
 * A per-row lookup would be four queries per message, on a job that batches 200
 * at a time. So `loadCompanyRules` reads the WHOLE company once — its offices,
 * its groups, the people who hold a rule of their own, and its holds — and
 * `ruleForMailbox` then answers from memory, keyed on `vm_target_extension`.
 * That column is the only mailbox key the platform has (`voicemail_inbox.py:40`
 * and `mwi.py:207` both key on it), which is why the patched SELECT adds it.
 *
 * WHERE EACH LEVEL LIVES — re-read against the LIVE schema on 181, 21 Sep 2026
 *   company   <tenant>.company_settings, section `company_policies`, at
 *             `data_retention.voicemails` — the LIVE path, unchanged
 *   office    <central>.site_policy_sections, section `voicemail_pin`,
 *             key `retention`
 *   group     <tenant>.ring_groups, `forward_call_actions.voicemail.retention`
 *   person    <central>.users, `settings.voicemail_pin.retention`
 *   holds     <central>.retention_policies (company-wide, LIVE) and
 *             <central>.voicemail_legal_holds (per mailbox, NEW)
 *
 * AUDIT D-13. This file used to select `ring_groups.settings` and
 * `ring_groups.site_uuid`. `SHOW CREATE TABLE ring_groups` on 181 has NEITHER:
 * the JSON column is `forward_call_actions` and the office column is `site`, a
 * text column holding `{"label": "<office name>", "value": "<sites.uuid>"}`.
 * That `value` resolves against central `sites.uuid` in every tenant that has a
 * department (29 of 29 rows sampled), so a department DOES have an office
 * identity and its office rung is resolvable. When it has none, this file says
 * so and resolves the mailbox at company level rather than guessing.
 *
 * AUDIT D-13, second half. A table that is not there yet is read as "nothing
 * set" ONLY when the database says ER_NO_SUCH_TABLE. Every other error — unknown
 * column, timeout, access denied — is UNKNOWN, and unknown holds. The old
 * predicate matched "Unknown column" too, so a wrong-column bug read as "this
 * company has no departments" and the fail-safe never fired.
 *
 * AUDIT D-3. The hold tables are read the other way round: a MISSING hold table
 * is also UNKNOWN, never "no holds". Neither `retention_policies` nor
 * `voicemail_legal_holds` exists on 181 today (0 rows in
 * information_schema.tables for either), so until the migration in
 * `migrations/` is deployed this holds every company's voicemails rather than
 * purging them under a hold nobody can see.
 *
 * "Deleting something under a hold is the one mistake this job must not make."
 *
 * -----------------------------------------------------------------------------
 * THE PURE HALF AND THE LOADING HALF ARE SEPARATE ON PURPOSE. `resolveRetention`
 * and `shouldPurge` take plain objects and are what
 * `tests/retention_rules_test.py`'s node counterpart drives; `loadCompanyRules`
 * is the only thing here that touches a database.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const DAYS_MIN = 1;
const DAYS_MAX = 3650;
const KEEP = { mode: "indefinite", days: null };

const parseJson = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (error) {
            return null;
        }
    }
    return value !== null && value !== undefined ? value : null;
};

const asObject = (value) => {
    const parsed = parseJson(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
};
exports.asObject = asObject;

const text = (value) => String(value === null || value === undefined ? "" : value).trim();

/** One stored retention node, or null when the level states no rule. */
const readRetentionNode = (raw) => {
    const node = asObject(raw);
    if (node.mode === "immediate")
        return { mode: "immediate", days: null };
    if (node.mode === "indefinite")
        return KEEP;
    if (node.mode !== "days")
        return null;
    const days = Number(node.days);
    if (!Number.isFinite(days) || days < DAYS_MIN)
        return null;
    return { mode: "days", days: Math.min(DAYS_MAX, Math.floor(days)) };
};
exports.readRetentionNode = readRetentionNode;

/** The company rule, from the LIVE path the sweep already reads. */
const companyRetention = (companyPolicies) =>
    readRetentionNode(asObject(asObject(companyPolicies).data_retention).voicemails);
exports.companyRetention = companyRetention;

/**
 * The rule in force for one mailbox, and which level set it.
 *
 * Nearest level wins, and a LOCK at the company or the office stops everything
 * below it — the same two rules the switch's own `resolve_policy_node` runs.
 * Returns { rule, source, locked }.
 */
const resolveRetention = (levels) => {
    const state = levels || {};
    const companyLocked = state.companyLocked === true;
    const officeLocked = state.officeLocked === true;

    if (companyLocked) {
        return { rule: state.company || KEEP, source: state.company ? "company" : "default", locked: true };
    }
    /* AUDIT D-4. The lock is read OUTSIDE the "did the office state a value"
       test, which is where `resolve_policy_node` on the switch and its port
       `resolvePinRule` both read it. An office that locks but states no rule of
       its own keeps the lock and hands down the nearest value below it as
       READ-ONLY; the old code consulted `officeLocked` only inside
       `if (state.office)`, so that lock was discarded and a person won. */
    if (officeLocked) {
        if (state.office)
            return { rule: state.office, source: "office", locked: true };
        if (state.person)
            return { rule: state.person, source: "person", locked: true };
        if (state.group)
            return { rule: state.group, source: "group", locked: true };
        return { rule: state.company || KEEP, source: state.company ? "company" : "default", locked: true };
    }
    if (state.person)
        return { rule: state.person, source: "person", locked: false };
    if (state.group)
        return { rule: state.group, source: "group", locked: false };
    if (state.office)
        return { rule: state.office, source: "office", locked: false };
    if (state.company)
        return { rule: state.company, source: "company", locked: false };
    return { rule: KEEP, source: "default", locked: false };
};
exports.resolveRetention = resolveRetention;

/** The moment before which a message under this rule is too old to keep. */
const cutoffFor = (rule, now) => {
    const at = now || new Date();
    if (!rule)
        return null;
    if (rule.mode === "immediate")
        return at;
    if (rule.mode === "days" && rule.days)
        return new Date(at.getTime() - rule.days * 86400 * 1000);
    return null;
};
exports.cutoffFor = cutoffFor;

const describeRule = (rule) => (rule && rule.mode === "days" ? `days:${rule.days}` : (rule && rule.mode) || "indefinite");
exports.describeRule = describeRule;

/**
 * The one cutoff that selects every message ANY rule in this company could
 * purge — the SHORTEST retention anybody has set.
 *
 * The deployed sweep uses the company's own cutoff, which is wrong the moment a
 * level below it keeps less: those messages would never appear in the batch at
 * all. Selecting on the shortest and then judging each row against its own
 * mailbox is the smallest change that cannot miss one.
 *
 * null means no level anywhere states a limit, so there is nothing to do.
 */
const selectionCutoff = (snapshot, now) => {
    const at = now || new Date();
    const shot = snapshot || {};
    const rules = [];
    const push = (rule) => { if (rule) rules.push(rule); };
    push(shot.company);
    Object.keys(shot.offices || {}).forEach((key) => push(shot.offices[key].retention));
    Object.keys(shot.groups || {}).forEach((key) => push(shot.groups[key].retention));
    Object.keys(shot.people || {}).forEach((key) => push(shot.people[key].retention));

    if (rules.some((rule) => rule.mode === "immediate"))
        return at;
    const days = rules.filter((rule) => rule.mode === "days").map((rule) => rule.days);
    if (!days.length)
        return null;
    return new Date(at.getTime() - Math.min.apply(null, days) * 86400 * 1000);
};
exports.selectionCutoff = selectionCutoff;

/** The shape `loadCompanyRules` returns when nothing could be read at all. */
const heldSnapshot = (reason) => ({
    company: null,
    companyLocked: false,
    offices: {},
    groups: {},
    people: {},
    companyHold: { scope: "company", mailbox: null, reason },
    mailboxHolds: {},
    unreadable: ["all"],
});
exports.heldSnapshot = heldSnapshot;

/**
 * Whether this one message is past its own mailbox's limit.
 *
 * Returns { purge, reason, rule, source }. `reason` is a printable sentence
 * whenever `purge` is false, because a purge job that cannot say what it
 * SKIPPED and why is not auditable.
 */
const shouldPurge = (message, levels, hold, now) => {
    if (hold) {
        const where = hold.scope === "company" ? "the whole company" : `mailbox ${hold.mailbox}`;
        const why = text(hold.reason);
        return {
            purge: false,
            reason: `legal hold on ${where}${why ? ` (${why})` : ""}`,
            rule: KEEP,
            source: "hold",
        };
    }

    const resolved = resolveRetention(levels);
    const cutoff = cutoffFor(resolved.rule, now);
    if (!cutoff) {
        return {
            purge: false,
            reason: "kept until somebody deletes it",
            rule: resolved.rule,
            source: resolved.source,
        };
    }

    const started = new Date(text((message || {}).start_stamp));
    if (Number.isNaN(started.getTime())) {
        /* No start stamp is no age, and a message of unknown age is not old. The
           deployed SELECT already excludes these with `start_stamp IS NOT NULL`;
           this is the same answer said again where it can be tested. */
        return { purge: false, reason: "no start time recorded", rule: resolved.rule, source: resolved.source };
    }

    if (started.getTime() >= cutoff.getTime()) {
        return {
            purge: false,
            reason: `younger than ${describeRule(resolved.rule)}`,
            rule: resolved.rule,
            source: resolved.source,
        };
    }

    return { purge: true, reason: "", rule: resolved.rule, source: resolved.source };
};
exports.shouldPurge = shouldPurge;

/**
 * Who owns an extension, most specific kind first. Written down as a list
 * rather than left to the order of two `if`s, because AUDIT D-2 is exactly the
 * bug that order caused: a soft-deleted PERSON holding extension 1001 shadowed
 * a LIVE DEPARTMENT on the same extension, and the department's 365 days were
 * replaced by a deleted person's absent rule.
 *
 * A person's own extension is their own mailbox, so `person` beats `group`.
 * That precedence only decides UNCONTESTED cases: when two LIVE holders claim
 * one extension the mailbox is contested and nothing is purged from it at all.
 */
const OWNER_PRECEDENCE = ["person", "group"];
exports.OWNER_PRECEDENCE = OWNER_PRECEDENCE;

/**
 * The levels that apply to one mailbox, out of a company snapshot.
 *
 * `extension` is `call_history.vm_target_extension`. An empty one cannot be
 * resolved past the company level, which is the honest answer: nothing on this
 * platform can say whose mailbox that message was in. A CONTESTED one is the
 * same answer for a different reason, and `holdForMailbox` holds it as well.
 */
const levelsForMailbox = (snapshot, extension) => {
    const shot = snapshot || {};
    const ext = text(extension);
    const levels = {
        company: shot.company || null,
        companyLocked: shot.companyLocked === true,
        office: null,
        officeLocked: false,
        group: null,
        person: null,
    };
    if (!ext || (shot.contested || {})[ext])
        return levels;

    const byKind = { person: (shot.people || {})[ext], group: (shot.groups || {})[ext] };
    for (let index = 0; index < OWNER_PRECEDENCE.length; index += 1) {
        const kind = OWNER_PRECEDENCE[index];
        const holder = byKind[kind];
        if (!holder)
            continue;
        levels[kind] = holder.retention || null;
        /* A department's office comes from `ring_groups.site`, a person's from
           `users.site_uuid`; both are already normalised to a bare uuid by
           `officeUuidFrom` when the snapshot was built. A holder with no office
           identity resolves at company level, which is stated, not silent. */
        const office = (shot.offices || {})[text(holder.site_uuid)];
        if (office) {
            levels.office = office.retention || null;
            levels.officeLocked = office.locked === true;
        }
        return levels;
    }
    return levels;
};
exports.levelsForMailbox = levelsForMailbox;

/**
 * The hold covering this mailbox, or null. A company hold covers everything,
 * and a CONTESTED extension is held on its own (AUDIT D-2): when two live
 * holders claim one extension nothing on this platform can say whose messages
 * these are, and a purge job that cannot say must not delete.
 */
const holdForMailbox = (snapshot, extension) => {
    const shot = snapshot || {};
    if (shot.companyHold)
        return shot.companyHold;
    const ext = text(extension);
    if (!ext)
        return null;
    const contested = (shot.contested || {})[ext];
    if (contested)
        return { scope: "mailbox", mailbox: ext, reason: contested };
    return (shot.mailboxHolds || {})[ext] || null;
};
exports.holdForMailbox = holdForMailbox;

/* -------------------------------------------------------------------------
 * The loading half. The ONLY thing in this file that touches a database.
 * ------------------------------------------------------------------------- */

/**
 * ONLY "that table has not been created yet" — MySQL 1146 / ER_NO_SUCH_TABLE.
 *
 * AUDIT D-13. The predicate this replaces also matched `Unknown column`,
 * `Unknown database` and a bare `doesn't exist`, so the `SELECT settings,
 * site_uuid FROM ring_groups` bug — two columns that exist in none of the 83
 * tenant schemas — raised `Unknown column 'site_uuid' in 'field list'`, was read
 * as "no departments", and the fail-safe never fired. Everything that is not
 * 1146 now propagates into `unreadable`, and unreadable holds.
 *
 * Sequelize wraps the driver error, so the code is looked for on the wrapper,
 * on `.original` and on `.parent` before the message is read at all.
 */
const ER_NO_SUCH_TABLE = 1146;

const noSuchTable = (error) => {
    if (!error)
        return false;
    const layers = [error, error.original, error.parent].filter(Boolean);
    if (layers.some((layer) => String(layer.code || "") === "ER_NO_SUCH_TABLE"))
        return true;
    if (layers.some((layer) => Number(layer.errno) === ER_NO_SUCH_TABLE))
        return true;
    /* Last resort, for a driver that surfaces neither code. Anchored on the
       1146 sentence itself, so `Unknown column` and `Unknown database` are not
       swallowed by a loose "doesn't exist". */
    return /ER_NO_SUCH_TABLE|Table\s+'[^']*'\s+doesn't exist|no such table/i.test(String(error.message || error));
};
exports.noSuchTable = noSuchTable;

/** One printable sentence for the dry-run report when a level could not be read. */
const unreadableReason = (level, error) =>
    `${level}: ${String((error && error.message) || error).split("\n")[0].slice(0, 160)}`;
exports.unreadableReason = unreadableReason;

/**
 * A department's office uuid out of `ring_groups.site`.
 *
 * On 181 that text column holds `{"label": "<office name>", "value": "<uuid>"}`
 * and the uuid resolves against central `sites.uuid`. A bare uuid string is
 * accepted too. Anything else means this department states no office, and the
 * caller resolves it at company level rather than inventing one.
 */
const officeUuidFrom = (raw) => {
    if (raw === null || raw === undefined)
        return null;
    if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed)
            return null;
        if (trimmed.charAt(0) !== "{" && trimmed.charAt(0) !== "[")
            return trimmed;
    }
    const node = asObject(raw);
    return text(node.value || node.uuid || node.site_uuid) || null;
};
exports.officeUuidFrom = officeUuidFrom;

/**
 * The company-wide voicemail legal hold, as THREE answers rather than two.
 *
 * AUDIT D-3. The deployed `legalHoldFor` reads `retention_policies` and returns
 * `false` when the table is missing — "no hold". That table exists in NO schema
 * on 181 (`information_schema.tables` returns 0 rows for `%retention%` and
 * `%hold%`, against a control of 4 `%voicemail%` tables), so the company legal
 * hold the Retention screen has always offered has never held anything, and
 * nobody could tell from the sweep's output.
 *
 * This reader is voicemail-only and lives here so that `legalHoldFor` itself
 * stays byte-for-byte the decision it is today for CALL RECORDINGS — the
 * patcher promises that and this keeps the promise.
 *
 * Returns { state: "held" | "clear" | "unknown", reason }. "unknown" is not a
 * hold on its own; the caller turns it into one, because a purge job that
 * cannot read the holds must not purge.
 */
const companyHoldState = (company, central, QueryTypes) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const rows = yield central.query("SELECT COUNT(*) AS n FROM retention_policies WHERE company_uuid = :company_uuid AND legal_hold = 1 AND data_type IN (:types)", { replacements: { company_uuid: (company || {}).uuid, types: ["voicemail"] }, type: QueryTypes.SELECT });
        const count = Number((rows && rows[0] && rows[0].n) || 0);
        return count > 0
            ? { state: "held", reason: "company legal hold" }
            : { state: "clear", reason: "" };
    }
    catch (error) {
        return {
            state: "unknown",
            reason: noSuchTable(error)
                ? "company legal hold: retention_policies has not been created yet, so no hold can be read"
                : unreadableReason("company legal hold", error),
        };
    }
});
exports.companyHoldState = companyHoldState;

/**
 * One company's whole retention picture, read once per sweep.
 *
 * `db` is the tenant connection the sweep already holds; `central` is the
 * platform sequelize. Every query is wrapped: a table that does not exist yet
 * contributes nothing, and a query that FAILS for any other reason is reported
 * so the caller can hold rather than guess.
 */
const loadCompanyRules = (company, db, central, companyPolicies, QueryTypes) => __awaiter(void 0, void 0, void 0, function* () {
    const snapshot = {
        company: companyRetention(companyPolicies),
        companyLocked: asObject(asObject(companyPolicies).data_retention).locked === true,
        offices: {},
        groups: {},
        people: {},
        contested: {},
        companyHold: null,
        mailboxHolds: {},
        unreadable: [],
    };

    /* Offices: site_policy_sections, section `voicemail_pin`, key `retention`. */
    try {
        const rows = yield central.query("SELECT site_uuid, settings FROM site_policy_sections WHERE company_uuid = :company_uuid AND section = 'voicemail_pin' ORDER BY site_uuid ASC", { replacements: { company_uuid: company.uuid }, type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const settings = asObject(row.settings);
            snapshot.offices[text(row.site_uuid)] = {
                retention: readRetentionNode(settings.retention),
                locked: settings.locked === true,
            };
        });
    }
    catch (error) {
        if (!noSuchTable(error))
            snapshot.unreadable.push(unreadableReason("offices", error));
    }

    /* Groups: the tenant's own ring_groups, read at the columns that EXIST —
       `forward_call_actions` (json) and `site` (text). AUDIT D-13.
       A contact centre's queue lives in MongoDB and is not read here; its
       mailbox therefore resolves at the office or company level until that
       reader is added. Said plainly rather than pretended. */
    try {
        const rows = yield db.query("SELECT extension, site, forward_call_actions FROM ring_groups WHERE extension IS NOT NULL AND extension <> '' ORDER BY extension ASC, uuid ASC", { type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const ext = text(row.extension);
            if (!ext)
                return;
            const actions = asObject(row.forward_call_actions);
            const holder = {
                site_uuid: officeUuidFrom(row.site),
                retention: readRetentionNode(asObject(actions.voicemail).retention),
            };
            /* Two live departments on one extension is the same contest as two
               live people, and gets the same answer: hold, do not purge. */
            if (snapshot.groups[ext])
                snapshot.contested[ext] = "two live departments claim this extension";
            snapshot.groups[ext] = holder;
        });
    }
    catch (error) {
        if (!noSuchTable(error))
            snapshot.unreadable.push(unreadableReason("groups", error));
    }

    /* People: LIVE rows only. AUDIT D-2 — this query had no `deleted_at IS
       NULL` and no ORDER BY, and its result was written into an object keyed on
       extension, so the last row for an extension won arbitrarily. On 181 there
       are 4191 rows with an extension and 150 live ones; every duplicate
       extension belongs to a soft-deleted person. A deleted person's rule could
       therefore govern a live person's — or a live DEPARTMENT's — mailbox. */
    try {
        const rows = yield central.query("SELECT uuid, extension, site_uuid, settings FROM users WHERE company_uuid = :company_uuid AND deleted_at IS NULL AND extension IS NOT NULL AND extension <> '' ORDER BY extension ASC, uuid ASC", { replacements: { company_uuid: company.uuid }, type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const ext = text(row.extension);
            if (!ext)
                return;
            const settings = asObject(row.settings);
            const holder = {
                site_uuid: text(row.site_uuid) || null,
                retention: readRetentionNode(asObject(settings.voicemail_pin).retention),
            };
            if (snapshot.people[ext])
                snapshot.contested[ext] = "two live people claim this extension";
            snapshot.people[ext] = holder;
        });
    }
    catch (error) {
        if (!noSuchTable(error))
            snapshot.unreadable.push(unreadableReason("people", error));
    }

    /* A live person and a live department on one extension — the C12 collision
       case. Neither wins; the mailbox is held and the report says why. */
    Object.keys(snapshot.people).forEach((ext) => {
        if (snapshot.groups[ext])
            snapshot.contested[ext] = "a live person and a live department claim this extension";
    });

    /* Per-mailbox holds. AUDIT D-3: a MISSING hold table is UNKNOWN, never "no
       holds". Neither `voicemail_legal_holds` nor the pre-existing
       `retention_policies` exists on 181 today, so the company-wide hold this
       raises is the only honest answer until the migration in `migrations/` is
       deployed. `legalHoldFor` in the sweep itself gets the same treatment. */
    try {
        const rows = yield central.query("SELECT mailbox_extension, reason FROM voicemail_legal_holds WHERE company_uuid = :company_uuid AND released_at IS NULL ORDER BY mailbox_extension ASC", { replacements: { company_uuid: company.uuid }, type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const ext = text(row.mailbox_extension);
            if (ext)
                snapshot.mailboxHolds[ext] = { scope: "mailbox", mailbox: ext, reason: row.reason || null };
        });
    }
    catch (error) {
        snapshot.unreadable.push(noSuchTable(error)
            ? "mailbox holds: voicemail_legal_holds has not been created yet, so no hold can be read"
            : unreadableReason("mailbox holds", error));
    }

    return snapshot;
});
exports.loadCompanyRules = loadCompanyRules;

/* The compiled-by-hand awaiter, the same one every other file in this dist
   carries. Declared last so the functions above read as themselves. */
function __awaiter(thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
}
