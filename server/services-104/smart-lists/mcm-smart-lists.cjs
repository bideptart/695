"use strict";
/*
 * MCM_SMART_LISTS_V1 - smart lists for contact-api (Leads > "New smart list").
 *
 * A smart list is a contact_group with groupMode "SMART" whose filterCriteria
 * is a rule:  { match: "all"|"any", rules: [ { field, op, value }, ... ] }.
 * Its members are MATERIALISED: the rule is evaluated in the caller's company
 * and the group's id is added to / removed from each contact's groupMeta, the
 * same field a static list uses. So every reader that already understands
 * lists (Leads list, contact/list?groupId, export, campaign-api's lead
 * assignment, which reads groupMeta straight from Mongo) keeps working
 * unchanged.
 *
 * Installed by ONE edit in routes/api.ts (see patch_contact_api.py):
 *   require(<this file>).install({ repo, HttpException, mongoose, joi })
 * which
 *   - wraps ContactRepository.upsertContactGroup: groupMode SMART is validated,
 *     saved through the original code, then its membership is refreshed.
 *     Anything else (a static list, a system list) goes to the original code
 *     untouched;
 *   - adds a read-time refresh in front of list / groupContactLeadList /
 *     exportContactGroup (one group) and groupList (the company's stale smart
 *     lists), at most once a minute per list when contacts changed and at
 *     least every 10 minutes otherwise, waiting at most 8 s;
 *   - marks the company's smart lists stale after contact writes done in this
 *     process (create / update / delete / tag / phone / sync / CRM webhooks);
 *   - provides two express handlers: previewRoute and refreshRoute.
 *
 * Never touched: groups with generatedBy SYSTEM (DEFAULT, HUBSPOT, ...: their
 * old filterCriteria {source: ...} is not a rule and they keep their own
 * membership), and every static list.
 */

const MARK = "MCM_SMART_LISTS_V1";
const MAX_RULES = 20;
const MAX_VALUES = 50;
const MAX_TEXT = 200;
const MAX_MEMBERS = 50000;
const CHUNK = 1000;
const STALE_AFTER_MS = 10 * 60 * 1000;      // refresh on read when older than this
const MIN_GAP_MS = 60 * 1000;               // ...or when marked stale, but not more often than this
const READ_WAIT_MS = 8000;                  // a read never waits longer than this for a refresh
const STALE_MARK_DEBOUNCE_MS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;

/* ── fields and operators ─────────────────────────────────────────────── */

const TEXT_OPS = ["eq", "neq", "contains", "starts_with", "in", "not_in", "exists", "not_exists"];
const CHOICE_OPS = ["eq", "neq", "in", "not_in", "exists", "not_exists"];
const OPS = ["eq", "neq", "contains", "starts_with", "in", "not_in", "exists", "not_exists", "before", "after", "gt", "lt"];

const OP_LABELS = {
    eq: "is", neq: "is not", contains: "contains", starts_with: "starts with",
    in: "is any of", not_in: "is none of", exists: "is set", not_exists: "is empty",
    before: "before", after: "after", gt: "more than", lt: "less than",
};

/* kind: text | cc | domain | choice | enum | bool | date | days */
const FIELDS = {
    name: { label: "Name", kind: "text", paths: ["name.first", "name.last"], ops: TEXT_OPS },
    phone_country_code: { label: "Phone country code", kind: "cc", paths: ["contact.phone"], ops: CHOICE_OPS },
    email_domain: { label: "Email domain", kind: "domain", paths: ["contact.email"], ops: ["eq", "neq", "contains", "in", "not_in", "exists", "not_exists"] },
    company: { label: "Company", kind: "text", paths: ["profile.company"], ops: TEXT_OPS },
    city: { label: "City", kind: "text", paths: ["address.city"], ops: TEXT_OPS },
    state: { label: "State / region", kind: "text", paths: ["address.state"], ops: TEXT_OPS },
    zipcode: { label: "Postcode / ZIP", kind: "text", paths: ["address.zipcode"], ops: TEXT_OPS },
    country: { label: "Country", kind: "choice", paths: ["address.country.value", "address.country.label"], ops: CHOICE_OPS },
    source: { label: "Source (CRM)", kind: "source", paths: ["crmMeta.sourceCrm", "mode"], ops: CHOICE_OPS },
    tag: { label: "Tag", kind: "enum", paths: ["tag"], ops: ["eq", "neq", "in", "not_in"], values: ["STANDARD", "VIP", "BLOCK", "DNC"] },
    consent: { label: "Consent to call", kind: "enum", paths: ["consent.status"], ops: ["eq", "neq", "in", "not_in"], values: ["GIVEN", "REFUSED", "UNKNOWN"], missingIs: "UNKNOWN" },
    gender: { label: "Gender", kind: "choice", paths: ["profile.gender"], ops: CHOICE_OPS },
    created: { label: "Added on", kind: "date", paths: ["createdAt"], ops: ["before", "after"] },
    created_days_ago: { label: "Added (days ago)", kind: "days", paths: ["createdAt"], ops: ["gt", "lt"] },
    is_vip: { label: "VIP", kind: "bool", paths: ["is_vip"], ops: ["eq", "neq"] },
    is_dnc: { label: "Do not call", kind: "bool", paths: ["is_dnc"], ops: ["eq", "neq"] },
    is_blocked: { label: "Blocked", kind: "bool", paths: ["is_blocked"], ops: ["eq", "neq"] },
};

/* ── small utilities ──────────────────────────────────────────────────── */

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
const rx = (pattern) => ({ $regex: pattern, $options: "i" });
const anyPath = (paths, make) => (paths.length === 1 ? make(paths[0]) : { $or: paths.map(make) });
const not = (q) => ({ $nor: [q] });
const isHex24 = (v) => typeof v === "string" && /^[0-9a-fA-F]{24}$/.test(v);
const nameOf = (c) => [c && c.name && c.name.first, c && c.name && c.name.last].filter((x) => x && String(x).trim()).join(" ").trim();
const maskPhone = (p) => {
    const digits = String(p || "").replace(/\D/g, "");
    if (!digits) return null;
    return (String(p).trim().startsWith("+") ? "+" : "") + "•".repeat(Math.max(digits.length - 4, 2)) + digits.slice(-4);
};

class RuleError extends Error {
    constructor(message, status) { super(message); this.status = status || 422; }
}

/* ── validation ───────────────────────────────────────────────────────── */

function loadJoi(deps) {
    return (deps && deps.joi && (deps.joi.default || deps.joi)) || require("joi");
}

function criteriaSchema(Joi) {
    return Joi.object({
        match: Joi.string().valid("all", "any").default("all"),
        rules: Joi.array().min(1).max(MAX_RULES).required().items(Joi.object({
            field: Joi.string().valid(...Object.keys(FIELDS)).required(),
            op: Joi.string().valid(...OPS).required(),
            value: Joi.any(),
        }).unknown(false)).messages({
            "array.max": `A smart list can have at most ${MAX_RULES} rules.`,
            "array.min": "A smart list needs at least one rule.",
        }),
    }).unknown(false).required();
}

function text1(v, what) {
    if (typeof v !== "string" && typeof v !== "number") throw new RuleError(`${what} needs a text value.`);
    const s = String(v).trim();
    if (!s) throw new RuleError(`${what} needs a value.`);
    if (s.length > MAX_TEXT) throw new RuleError(`${what}: the value is longer than ${MAX_TEXT} characters.`);
    return s;
}

function list1(v, what, each) {
    if (!Array.isArray(v) || !v.length) throw new RuleError(`${what} needs a list of values.`);
    if (v.length > MAX_VALUES) throw new RuleError(`${what}: at most ${MAX_VALUES} values.`);
    return Array.from(new Set(v.map((x) => each(x, what))));
}

function ccValue(v, what) {
    const s = text1(v, what).replace(/^\+/, "").replace(/\s+/g, "");
    if (!/^\d{1,4}$/.test(s)) throw new RuleError(`${what}: a country code is 1 to 4 digits, like 1 or 44.`);
    return s;
}

function domainValue(v, what) {
    const s = text1(v, what).replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9.-]{1,200}$/.test(s)) throw new RuleError(`${what}: "${s}" is not an email domain.`);
    return s;
}

function enumValue(spec) {
    return (v, what) => {
        const s = text1(v, what).toUpperCase();
        if (!spec.values.includes(s)) throw new RuleError(`${what}: must be one of ${spec.values.join(", ")}.`);
        return s;
    };
}

function boolValue(v, what) {
    if (v === true || v === "true" || v === 1 || v === "1") return true;
    if (v === false || v === "false" || v === 0 || v === "0") return false;
    throw new RuleError(`${what} needs true or false.`);
}

function dateValue(v, what) {
    const s = text1(v, what);
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
    const d = new Date(dateOnly ? `${s}T00:00:00.000Z` : s);
    if (Number.isNaN(d.getTime())) throw new RuleError(`${what}: "${s}" is not a date (use YYYY-MM-DD).`);
    return { iso: dateOnly ? s : d.toISOString(), dateOnly };
}

function daysValue(v, what) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 36500) throw new RuleError(`${what} needs a whole number of days (0 to 36500).`);
    return n;
}

/**
 * Validate and normalise a rule. Returns { match, rules } (only known keys).
 * Throws RuleError(422) with a sentence a person can read.
 */
function validateCriteria(input, deps) {
    const Joi = loadJoi(deps);
    if (input === null || input === undefined || typeof input !== "object" || Array.isArray(input)) {
        throw new RuleError("A smart list needs a rule: { match, rules: [ { field, op, value } ] }.");
    }
    const { error, value } = criteriaSchema(Joi).validate(input, { abortEarly: true, convert: true });
    if (error) throw new RuleError(error.details && error.details[0] ? error.details[0].message.replace(/"/g, "") : "Invalid rule.");
    const rules = value.rules.map((r, i) => {
        const spec = FIELDS[r.field];
        const what = `Rule ${i + 1} (${spec.label} ${OP_LABELS[r.op]})`;
        if (!spec.ops.includes(r.op)) {
            throw new RuleError(`Rule ${i + 1}: ${spec.label} cannot use "${OP_LABELS[r.op]}". Allowed: ${spec.ops.map((o) => OP_LABELS[o]).join(", ")}.`);
        }
        if (r.op === "exists" || r.op === "not_exists") return { field: r.field, op: r.op };
        const multi = r.op === "in" || r.op === "not_in";
        let one;
        switch (spec.kind) {
            case "cc": one = ccValue; break;
            case "domain": one = r.op === "contains" ? text1 : domainValue; break;
            case "enum": one = enumValue(spec); break;
            case "bool": return { field: r.field, op: r.op, value: boolValue(r.value, what) };
            case "date": return { field: r.field, op: r.op, value: dateValue(r.value, what).iso };
            case "days": return { field: r.field, op: r.op, value: daysValue(r.value, what) };
            case "source": one = (v, w) => text1(v, w).toUpperCase().replace(/[\s-]+/g, "_"); break;
            default: one = text1;
        }
        return { field: r.field, op: r.op, value: multi ? list1(r.value, what, one) : one(r.value, what) };
    });
    return { match: value.match, rules };
}

/* ── rule -> Mongo query ──────────────────────────────────────────────── */

function textPositive(spec, op, value) {
    const alt = (vals) => `(?:${vals.map(escapeRegex).join("|")})`;
    switch (op) {
        case "eq": {
            const one = anyPath(spec.paths, (p) => ({ [p]: rx(`^${escapeRegex(value)}$`) }));
            // "Ann Lee" also matches first "Ann" + last "Lee"
            if (spec.paths[0] === "name.first" && /\s/.test(value)) {
                const [first, ...rest] = value.split(/\s+/);
                return { $or: [one, { $and: [{ "name.first": rx(`^${escapeRegex(first)}$`) }, { "name.last": rx(`^${escapeRegex(rest.join(" "))}$`) }] }] };
            }
            return one;
        }
        case "contains": return anyPath(spec.paths, (p) => ({ [p]: rx(escapeRegex(value)) }));
        case "starts_with": return anyPath(spec.paths, (p) => ({ [p]: rx(`^${escapeRegex(value)}`) }));
        case "in": return anyPath(spec.paths, (p) => ({ [p]: rx(`^${alt(value)}$`) }));
        default: return null;
    }
}

const hasValue = (paths) => anyPath(paths, (p) => ({ [p]: { $exists: true, $nin: [null, ""] } }));

function ruleQuery(rule, now) {
    const spec = FIELDS[rule.field];
    const { op, value } = rule;
    if (op === "exists") return hasValue(spec.paths);
    if (op === "not_exists") return not(hasValue(spec.paths));
    const negate = op === "neq" || op === "not_in";
    const posOp = op === "neq" ? "eq" : op === "not_in" ? "in" : op;
    let q;
    switch (spec.kind) {
        case "text":
        case "choice":
            q = textPositive(spec, posOp, value);
            break;
        case "source": {
            const vals = Array.isArray(value) ? value : [value];
            // HUBSPOT matches "HUBSPOT" and "hubspot"; MS_TEAMS also "ms teams" / "ms-teams"
            const pat = `^(?:${vals.map((v) => escapeRegex(v).replace(/_/g, "[_ -]?")).join("|")})$`;
            q = anyPath(spec.paths, (p) => ({ [p]: rx(pat) }));
            break;
        }
        case "cc": {
            const codes = (Array.isArray(value) ? value : [value]).join("|");
            // "+44...", "0044...", or digits only with the code in front and at
            // least 11 digits in all (a 10-digit local number has no code).
            q = { "contact.phone": { $regex: `^\\s*(?:\\+\\s*(?:${codes})|00(?:${codes})|(?=(?:\\D*\\d){11})(?:${codes}))` } };
            break;
        }
        case "domain": {
            if (posOp === "contains") q = { "contact.email": rx(`@[^@]*${escapeRegex(value)}[^@]*$`) };
            else {
                const vals = Array.isArray(value) ? value : [value];
                q = { "contact.email": rx(`@(?:${vals.map(escapeRegex).join("|")})$`) };
            }
            break;
        }
        case "enum": {
            const vals = Array.isArray(value) ? value : [value];
            const path = spec.paths[0];
            q = { [path]: { $in: vals } };
            if (spec.missingIs && vals.includes(spec.missingIs)) q = { $or: [q, { [path]: { $exists: false } }, { [path]: null }] };
            break;
        }
        case "bool": {
            const path = spec.paths[0];
            const want = op === "neq" ? !value : value;
            return want ? { [path]: true } : { [path]: { $ne: true } };
        }
        case "date": {
            const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
            const d = new Date(dateOnly ? `${value}T00:00:00.000Z` : value);
            if (op === "before") return { createdAt: { $lt: d } };
            return { createdAt: dateOnly ? { $gte: new Date(d.getTime() + DAY_MS) } : { $gt: d } };
        }
        case "days": {
            const cut = new Date(now.getTime() - value * DAY_MS);
            return op === "gt" ? { createdAt: { $lt: cut } } : { createdAt: { $gt: cut } };
        }
        default:
            throw new RuleError(`Unknown field ${rule.field}.`);
    }
    if (!q) throw new RuleError(`${spec.label} cannot use "${OP_LABELS[op]}".`);
    return negate ? not(q) : q;
}

/** The base every smart list query starts from: the caller's company, the list's kind, the list's client. */
function baseQuery({ companyId, type, clientUuid }) {
    if (!companyId) throw new RuleError("Company context is required.");
    const q = { companyId: String(companyId) };
    if (String(type || "").toUpperCase() === "LEAD") q.type = "LEAD";
    else q.type = { $ne: "LEAD" };
    if (clientUuid) q.client_uuid = String(clientUuid);
    return q;
}

/** Full Mongo filter for a (validated) criteria object. */
function compile(criteria, scope, now) {
    const at = now || new Date();
    const parts = criteria.rules.map((r) => ruleQuery(r, at));
    const ruleQ = parts.length === 1 ? parts[0] : criteria.match === "any" ? { $or: parts } : { $and: parts };
    return { $and: [baseQuery(scope), ruleQ] };
}

const isRuleCriteria = (fc) => Boolean(fc && typeof fc === "object" && !Array.isArray(fc) && Array.isArray(fc.rules));
const isSmartGroup = (g) => Boolean(g && g.groupMode === "SMART" && g.generatedBy !== "SYSTEM" && isRuleCriteria(g.filterCriteria));

/* ── the install ──────────────────────────────────────────────────────── */

function install(deps) {
    const repo = deps && deps.repo;
    if (!repo) throw new Error(`${MARK}: install needs { repo }`);
    if (repo.__mcmSmartLists) return repo.__mcmSmartLists;
    const mongoose = deps.mongoose && (deps.mongoose.default || deps.mongoose);
    const HttpException = deps.HttpException || RuleError;
    const log = deps.log || ((...a) => console.log(`[${MARK}]`, ...a));
    const now = deps.now || (() => new Date());
    const oid = (v) => (v && typeof v === "object" ? v : new mongoose.Types.ObjectId(String(v)));
    const http = (status, message) => new HttpException(status, message);
    const asHttp = (e) => (e instanceof RuleError ? http(e.status, e.message) : e);

    const running = new Map();     // `${db}:${groupId}` -> Promise
    const staleMarks = new Map();  // `${db}:${company}` -> time of last mark

    const tenant = async (userData) => {
        const db = await repo.getTenantDBFromUser(userData);
        return { db, Group: db.models.contact_group, Contact: db.models.contact, key: db.name || userData.connectionTenant };
    };

    async function countMatches(ctx, criteria, scope) {
        return ctx.Contact.countDocuments(compile(criteria, scope, now()));
    }

    /** Evaluate the rule and write membership. Returns { added, removed, total }. */
    async function refreshGroup(ctx, group, userData) {
        const lockKey = `${ctx.key}:${group._id}`;
        if (running.has(lockKey)) return running.get(lockKey);
        const job = (async () => {
            const criteria = validateCriteria(group.filterCriteria, deps);
            const scope = { companyId: userData.companyUuid, type: group.type, clientUuid: group.client_uuid };
            const filter = compile(criteria, scope, now());
            const total = await ctx.Contact.countDocuments(filter);
            if (total > MAX_MEMBERS) {
                throw new RuleError(`This rule matches ${total} people; a smart list can hold up to ${MAX_MEMBERS}. Narrow the rule.`);
            }
            const gid = oid(group._id);
            const matched = await ctx.Contact.find(filter).select("_id").lean();
            const current = await ctx.Contact.find({ companyId: String(userData.companyUuid), groupMeta: gid }).select("_id").lean();
            const want = new Set(matched.map((d) => String(d._id)));
            const have = new Set(current.map((d) => String(d._id)));
            const toAdd = matched.filter((d) => !have.has(String(d._id))).map((d) => d._id);
            const toRemove = current.filter((d) => !want.has(String(d._id))).map((d) => d._id);
            // Native collection: no casting surprises and no updatedAt bump on every person.
            for (let i = 0; i < toAdd.length; i += CHUNK) {
                await ctx.Contact.collection.updateMany(
                    { _id: { $in: toAdd.slice(i, i + CHUNK) }, companyId: String(userData.companyUuid) },
                    { $addToSet: { groupMeta: gid } });
            }
            for (let i = 0; i < toRemove.length; i += CHUNK) {
                await ctx.Contact.collection.updateMany(
                    { _id: { $in: toRemove.slice(i, i + CHUNK) }, companyId: String(userData.companyUuid) },
                    { $pull: { groupMeta: gid } });
            }
            const at = now();
            await ctx.Group.collection.updateOne(
                { _id: gid, companyId: String(userData.companyUuid) },
                { $set: { smartRefreshedAt: at, smartStale: false, smartMatchCount: total } });
            if (toAdd.length || toRemove.length) log(`list ${gid} refreshed: +${toAdd.length} -${toRemove.length} = ${total}`);
            return { added: toAdd.length, removed: toRemove.length, total, refreshedAt: at.toISOString() };
        })();
        running.set(lockKey, job);
        try { return await job; } finally { running.delete(lockKey); }
    }

    const due = (g, at) => {
        const last = g.smartRefreshedAt ? new Date(g.smartRefreshedAt).getTime() : 0;
        const age = at.getTime() - last;
        return !last || age > STALE_AFTER_MS || (g.smartStale === true && age > MIN_GAP_MS);
    };

    const withBudget = (p) => Promise.race([p, new Promise((r) => { const t = setTimeout(r, READ_WAIT_MS); if (t.unref) t.unref(); })]);

    async function refreshOnRead(userData, groupId) {
        try {
            if (!userData || !userData.companyUuid || !isHex24(String(groupId || ""))) return;
            const ctx = await tenant(userData);
            const g = await ctx.Group.findOne({ _id: String(groupId), companyId: String(userData.companyUuid) }).lean();
            if (!isSmartGroup(g) || !due(g, now())) return;
            const p = refreshGroup(ctx, g, userData).catch((e) => log(`read-time refresh of ${groupId} skipped: ${e && e.message}`));
            await withBudget(p);
        } catch (e) {
            log(`read-time refresh skipped: ${e && e.message}`);
        }
    }

    async function refreshCompanyOnRead(userData) {
        try {
            if (!userData || !userData.companyUuid) return;
            const ctx = await tenant(userData);
            const groups = await ctx.Group.find({ companyId: String(userData.companyUuid), groupMode: "SMART", generatedBy: { $ne: "SYSTEM" }, "filterCriteria.rules.0": { $exists: true } })
                .sort({ smartRefreshedAt: 1 }).limit(10).lean();
            const at = now();
            const stale = groups.filter((g) => isSmartGroup(g) && due(g, at));
            if (!stale.length) return;
            const p = (async () => {
                for (const g of stale) {
                    await refreshGroup(ctx, g, userData).catch((e) => log(`read-time refresh of ${g._id} skipped: ${e && e.message}`));
                }
            })();
            await withBudget(p);
        } catch (e) {
            log(`read-time refresh skipped: ${e && e.message}`);
        }
    }

    function markStale(userData) {
        if (!userData || !userData.companyUuid || !userData.connectionTenant) return;
        const k = `${userData.connectionTenant}:${userData.companyUuid}`;
        const t = Date.now();
        if (t - (staleMarks.get(k) || 0) < STALE_MARK_DEBOUNCE_MS) return;
        staleMarks.set(k, t);
        Promise.resolve().then(async () => {
            const ctx = await tenant(userData);
            await ctx.Group.collection.updateMany(
                { companyId: String(userData.companyUuid), groupMode: "SMART", generatedBy: { $ne: "SYSTEM" }, "filterCriteria.rules.0": { $exists: true } },
                { $set: { smartStale: true } });
        }).catch((e) => log(`could not mark smart lists stale: ${e && e.message}`));
    }

    /* ── wraps ── */
    const orig = {};
    const wrap = (name, make) => {
        if (typeof repo[name] !== "function") return false;
        orig[name] = repo[name];
        repo[name] = make(orig[name]);
        return true;
    };

    wrap("upsertContactGroup", (original) => async function (requestData, userData) {
        const rd = requestData || {};
        let existing = null;
        if (rd.groupMode === undefined && rd.groupId && isHex24(String(rd.groupId)) && userData && userData.companyUuid) {
            try {
                const ctx = await tenant(userData);
                existing = await ctx.Group.findOne({ _id: String(rd.groupId), companyId: String(userData.companyUuid) }).lean();
            } catch (e) { existing = null; }
        }
        const keepSmart = rd.groupMode === undefined && isSmartGroup(existing);
        if (rd.groupMode !== "SMART" && !keepSmart) return original.call(this, requestData, userData);

        // ---- a smart list ----
        if (!userData || !userData.companyUuid) throw http(422, "Company context is required.");
        const ctx = await tenant(userData);
        if (!existing && rd.groupId && isHex24(String(rd.groupId))) {
            existing = await ctx.Group.findOne({ _id: String(rd.groupId), companyId: String(userData.companyUuid) }).lean();
        }
        if (existing && existing.generatedBy === "SYSTEM") return original.call(this, requestData, userData);
        for (const k of ["contactIds", "leadIds", "idsToBeRemoved"]) {
            if (Array.isArray(rd[k]) && rd[k].length) {
                throw http(422, "A smart list's people come from its rule; they cannot be added or removed by hand. Change the rule, or make it a static list.");
            }
        }
        let criteria;
        try {
            criteria = validateCriteria(rd.filterCriteria !== undefined && rd.filterCriteria !== null ? rd.filterCriteria : existing && existing.filterCriteria, deps);
        } catch (e) { throw asHttp(e); }
        // The original code saves `type` from the request (missing = CONTACT, even on an
        // update of a LEAD list); for a smart list a missing type keeps the list's own.
        const type = rd.type ? (`${rd.type}`.trim().toUpperCase() === "LEAD" ? "LEAD" : "CONTACT") : existing && existing.type === "LEAD" ? "LEAD" : "CONTACT";
        const clientUuid = Object.prototype.hasOwnProperty.call(rd, "client_uuid") ? rd.client_uuid : existing && existing.client_uuid;
        const n = await countMatches(ctx, criteria, { companyId: userData.companyUuid, type, clientUuid });
        if (n > MAX_MEMBERS) throw http(422, `This rule matches ${n} people; a smart list can hold up to ${MAX_MEMBERS}. Narrow the rule.`);

        const result = await original.call(this, Object.assign({}, rd, { type, groupMode: "SMART", filterCriteria: criteria, contactIds: [], leadIds: [], idsToBeRemoved: [] }), userData);
        const group = result && result.group;
        if (group && group._id) {
            try {
                result.smart = await refreshGroup(ctx, Object.assign({}, group, { filterCriteria: criteria, type: group.type || type }), userData);
            } catch (e) {
                log(`list ${group._id} saved but not refreshed: ${e && e.message}`);
                result.smart = { error: (e && e.message) || "refresh failed", pending: true };
                ctx.Group.collection.updateOne({ _id: oid(group._id) }, { $set: { smartStale: true } }).catch(() => {});
            }
        }
        return result;
    });

    for (const name of ["list", "groupContactLeadList", "exportContactGroup"]) {
        wrap(name, (original) => async function (requestData, userData) {
            if (requestData && requestData.groupId) await refreshOnRead(userData, requestData.groupId);
            return original.call(this, requestData, userData);
        });
    }
    wrap("groupList", (original) => async function (requestData, userData) {
        await refreshCompanyOnRead(userData);
        return original.call(this, requestData, userData);
    });

    const WRITES = ["upsert", "upsertLegacy", "bulkUpsert", "addPhone", "removePhone", "delete", "updateTag", "sourceUpdate", "sync",
        "findOrCreate", "hubspotWebhook", "zohoWebhook", "pipedriveWebhook", "msTeamsWebhook", "salesforceWebhook", "mondayWebhook", "zenddeskWebhook"];
    const hooked = [];
    for (const name of WRITES) {
        const ok = wrap(name, (original) => async function (...args) {
            const out = await original.apply(this, args);
            markStale(args[1]);
            return out;
        });
        if (ok) hooked.push(name);
    }

    /* ── express handlers (after ContactAuth) ── */
    const send = (res, status, body) => res.status(status).send(body);
    const fail = (res, e) => {
        const status = Number(e && e.status) || 500;
        if (status >= 500) log(`request failed: ${e && e.stack ? e.stack.split("\n")[0] : e}`);
        return send(res, status, { success: false, error: { message: (e && e.message) || "Something went wrong" } });
    };

    async function preview(body, userData) {
        const b = body || {};
        const type = String(b.type || "").toUpperCase();
        if (type !== "LEAD" && type !== "CONTACT") throw new RuleError('type must be "LEAD" or "CONTACT".');
        if (b.client_uuid !== undefined && b.client_uuid !== null && typeof b.client_uuid !== "string") throw new RuleError("client_uuid must be text.");
        const criteria = validateCriteria(b.filterCriteria, deps);
        const ctx = await tenant(userData);
        const filter = compile(criteria, { companyId: userData.companyUuid, type, clientUuid: b.client_uuid }, now());
        const count = await ctx.Contact.countDocuments(filter);
        const rows = await ctx.Contact.find(filter).select("_id name contact.phone type").sort({ createdAt: -1 }).limit(10).lean();
        return {
            count,
            cap: MAX_MEMBERS,
            tooMany: count > MAX_MEMBERS,
            sample: rows.map((r) => ({ _id: r._id, name: nameOf(r) || null, phone: maskPhone(r.contact && r.contact.phone), type: r.type || "CONTACT" })),
        };
    }

    async function refresh(body, userData) {
        const groupId = String((body && body.groupId) || "").trim();
        if (!groupId) throw new RuleError("Group ID is required.");
        if (!isHex24(groupId)) throw new RuleError("Invalid group ID.");
        const ctx = await tenant(userData);
        const g = await ctx.Group.findOne({ _id: groupId, companyId: String(userData.companyUuid) }).lean();
        if (!g) throw new RuleError("List not found.", 404);
        if (!isSmartGroup(g)) throw new RuleError("This list is not a smart list.");
        return Object.assign({ groupId }, await refreshGroup(ctx, g, userData));
    }

    const api = {
        MARK,
        hooked,
        refreshGroup,
        previewRoute: async (req, res) => {
            try { return send(res, 200, { success: true, data: await preview(req.body, req.user) }); } catch (e) { return fail(res, e); }
        },
        refreshRoute: async (req, res) => {
            try { return send(res, 200, { success: true, data: await refresh(req.body, req.user) }); } catch (e) { return fail(res, e); }
        },
    };
    Object.defineProperty(repo, "__mcmSmartLists", { value: api, enumerable: false });
    log(`installed (smart lists; write hooks: ${hooked.length})`);
    return api;
}

/** What the portal shows: field -> label, allowed ops (with labels), value kind. */
function catalogue() {
    return Object.keys(FIELDS).map((field) => ({
        field,
        label: FIELDS[field].label,
        kind: FIELDS[field].kind,
        values: FIELDS[field].values || undefined,
        ops: FIELDS[field].ops.map((op) => ({ op, label: OP_LABELS[op] })),
    }));
}

module.exports = {
    MARK, MAX_RULES, MAX_MEMBERS, FIELDS, OPS, OP_LABELS,
    RuleError, validateCriteria, compile, ruleQuery, baseQuery, isSmartGroup, maskPhone, escapeRegex, catalogue, install,
};
