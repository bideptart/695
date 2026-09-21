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
 * WHERE EACH LEVEL LIVES
 *   company   <tenant>.company_settings, section `company_policies`, at
 *             `data_retention.voicemails` — the LIVE path, unchanged
 *   office    <central>.site_policy_sections, section `voicemail_pin`,
 *             key `retention`
 *   group     <tenant>.ring_groups, `settings.voicemail.retention`
 *   person    <central>.users, `settings.voicemail_pin.retention`
 *   holds     <central>.retention_policies (company-wide, LIVE) and
 *             <central>.voicemail_legal_holds (per mailbox, NEW)
 *
 * A table that is not there yet is read as "nothing set", never as "delete it".
 * A query that FAILS is read as a hold, which is the same fail-closed the
 * existing `legalHoldFor` already has: "Deleting something under a hold is the
 * one mistake this job must not make."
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
    if (state.office) {
        if (officeLocked)
            return { rule: state.office, source: "office", locked: true };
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
 * The levels that apply to one mailbox, out of a company snapshot.
 *
 * `extension` is `call_history.vm_target_extension`. An empty one cannot be
 * resolved past the company level, which is the honest answer: nothing on this
 * platform can say whose mailbox that message was in.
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
    if (!ext)
        return levels;

    const person = (shot.people || {})[ext];
    if (person) {
        levels.person = person.retention || null;
        const office = (shot.offices || {})[text(person.site_uuid)];
        if (office) {
            levels.office = office.retention || null;
            levels.officeLocked = office.locked === true;
        }
        return levels;
    }

    const group = (shot.groups || {})[ext];
    if (group) {
        levels.group = group.retention || null;
        const office = (shot.offices || {})[text(group.site_uuid)];
        if (office) {
            levels.office = office.retention || null;
            levels.officeLocked = office.locked === true;
        }
    }
    return levels;
};
exports.levelsForMailbox = levelsForMailbox;

/** The hold covering this mailbox, or null. A company hold covers everything. */
const holdForMailbox = (snapshot, extension) => {
    const shot = snapshot || {};
    if (shot.companyHold)
        return shot.companyHold;
    const ext = text(extension);
    if (!ext)
        return null;
    return (shot.mailboxHolds || {})[ext] || null;
};
exports.holdForMailbox = holdForMailbox;

/* -------------------------------------------------------------------------
 * The loading half. The ONLY thing in this file that touches a database.
 * ------------------------------------------------------------------------- */

const missingTable = (error) =>
    /doesn't exist|ER_NO_SUCH_TABLE|no such table|Unknown database|Unknown column/i.test(String((error && error.message) || error));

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
        companyHold: null,
        mailboxHolds: {},
        unreadable: [],
    };

    /* Offices: site_policy_sections, section `voicemail_pin`, key `retention`. */
    try {
        const rows = yield central.query("SELECT site_uuid, settings FROM site_policy_sections WHERE company_uuid = :company_uuid AND section = 'voicemail_pin'", { replacements: { company_uuid: company.uuid }, type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const settings = asObject(row.settings);
            snapshot.offices[text(row.site_uuid)] = {
                retention: readRetentionNode(settings.retention),
                locked: settings.locked === true,
            };
        });
    }
    catch (error) {
        if (!missingTable(error))
            snapshot.unreadable.push("offices");
    }

    /* Groups: the tenant's own ring_groups. A contact centre's queue lives in
       MongoDB and is not read here; its mailbox therefore resolves at the office
       or company level until that reader is added. Said plainly rather than
       pretended. */
    try {
        const rows = yield db.query("SELECT extension, site_uuid, settings FROM ring_groups WHERE extension IS NOT NULL AND extension <> ''", { type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const settings = asObject(row.settings);
            snapshot.groups[text(row.extension)] = {
                site_uuid: row.site_uuid || null,
                retention: readRetentionNode(asObject(settings.voicemail).retention),
            };
        });
    }
    catch (error) {
        if (!missingTable(error))
            snapshot.unreadable.push("groups");
    }

    /* People: only those who hold a rule of their own, or belong to an office.
       Everybody else resolves at a level above and needs no row here. */
    try {
        const rows = yield central.query("SELECT extension, site_uuid, settings FROM users WHERE company_uuid = :company_uuid AND extension IS NOT NULL AND extension <> ''", { replacements: { company_uuid: company.uuid }, type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const settings = asObject(row.settings);
            snapshot.people[text(row.extension)] = {
                site_uuid: row.site_uuid || null,
                retention: readRetentionNode(asObject(settings.voicemail_pin).retention),
            };
        });
    }
    catch (error) {
        if (!missingTable(error))
            snapshot.unreadable.push("people");
    }

    /* Per-mailbox holds. A new table; missing means no hold, exactly as the
       company hold check already treats its own missing table. */
    try {
        const rows = yield central.query("SELECT mailbox_extension, reason FROM voicemail_legal_holds WHERE company_uuid = :company_uuid AND released_at IS NULL", { replacements: { company_uuid: company.uuid }, type: QueryTypes.SELECT });
        rows.forEach((row) => {
            const ext = text(row.mailbox_extension);
            if (ext)
                snapshot.mailboxHolds[ext] = { scope: "mailbox", mailbox: ext, reason: row.reason || null };
        });
    }
    catch (error) {
        if (!missingTable(error))
            snapshot.unreadable.push("mailbox holds");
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
