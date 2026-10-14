"use strict";
/* Stripe test / live modes, per company: the reads and writes.
 *
 * The decisions are in helpers/stripeModes.js; this is the database. Every
 * table and column it uses was added by apply-stripe-modes.sh (see the top of
 * that script); none is renamed or dropped.
 *
 *   detailsFor(company_uuid, website_uuid)  the keys a request gets, or null when
 *                                           the organisation has no modes yet
 *                                           (getStripeDetails then does what it
 *                                           always did)
 *   paymentFor(company_uuid)                the company's mode and publishable key
 *                                           (for the customer portal; never a secret)
 *   organisation(uuid) / saveSet / setDefault / switchCompany / companies /
 *   companyFacts / audit / auditList        the back office
 *
 * Secrets are decrypted only to be used or masked here and never logged.
 * Marker: MCM_STRIPE_MODES_V2.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const { QueryTypes } = require("sequelize");
const modes = require("./stripeModes");

const db = () => require("../config/database").sequelize;
const helper = () => require("./CommonHelper").default;
const text = (value) => String(value === null || value === undefined ? "" : value).trim();

const select = (sql, replacements, transaction) => db().query(sql, { replacements, type: QueryTypes.SELECT, transaction });
const run = (sql, replacements, transaction) => db().query(sql, { replacements, transaction });
/* How many rows a raw statement changed: an INSERT answers [insertId, affectedRows],
   an UPDATE or DELETE [header, header]. */
const affected = (answer) => {
    if (!Array.isArray(answer))
        return 0;
    if (typeof answer[1] === "number")
        return answer[1];
    const header = answer[0] && typeof answer[0] === "object" ? answer[0] : answer[1];
    return Number(header && header.affectedRows) || 0;
};

const decrypt = async (value) => {
    const v = text(value);
    if (!v)
        return "";
    try {
        return text(await helper().decrypt(v));
    }
    catch (error) {
        return "";
    }
};
const encrypt = async (value) => (text(value) ? helper().encrypt(text(value)) : "");

/* A mode's set as stored: encrypted JSON. */
const readSet = async (stored) => {
    const plain = await decrypt(stored);
    if (!plain)
        return null;
    try {
        const set = JSON.parse(plain);
        return set && typeof set === "object" ? set : null;
    }
    catch (error) {
        return null;
    }
};
const writeSet = async (set) => encrypt(JSON.stringify(set));

const ORG_COLUMNS = "uuid, api_url, sub_domain, domain, stripe_default_mode, stripe_test_keys, stripe_live_keys, stripe_account_name, stripe_publish_key, stripe_secret_key, stripe_webhook_secret";

const readOrganisation = async (uuid, transaction, lock) => {
    const rows = await select(`SELECT ${ORG_COLUMNS} FROM website_settings WHERE uuid = ? LIMIT 1${lock ? " FOR UPDATE" : ""}`, [text(uuid)], transaction);
    return rows[0] || null;
};

const activeOf = async (row) => ({
    stripe_account_name: text(row.stripe_account_name),
    stripe_publish_key: text(row.stripe_publish_key),
    stripe_secret_key: await decrypt(row.stripe_secret_key),
    stripe_webhook_secret: await decrypt(row.stripe_webhook_secret),
});

const setsOf = async (row) => ({
    test: await readSet(row.stripe_test_keys),
    live: await readSet(row.stripe_live_keys),
});

/** The organisation's default mode: as set, or else the mode of its active publishable key. */
const defaultModeOf = (row) => modes.normalMode(row && row.stripe_default_mode) || modes.keyFacts(row && row.stripe_publish_key).mode || null;

/**
 * The keys a request gets (getStripeDetails), or null when this organisation
 * has no modes yet - no default, no saved set, no company mode - so the old
 * code runs exactly as before.
 */
const MISSING_SCHEMA = new Set(["ER_BAD_FIELD_ERROR", "ER_NO_SUCH_TABLE"]);
let warnedSchema = false;
const detailsFor = async (company_uuid, website_uuid) => {
    try {
        return await detailsForInner(company_uuid, website_uuid);
    }
    catch (error) {
        const code = error && (error.original && error.original.code || error.parent && error.parent.code || error.code);
        if (MISSING_SCHEMA.has(code)) {
            /* The columns are not there (the schema step was not run, or was put
               back): the old code runs, as before this patch. */
            if (!warnedSchema) {
                warnedSchema = true;
                console.warn("[stripe-modes] the Stripe mode columns are missing; using the organisation's active keys as before");
            }
            return null;
        }
        throw error;
    }
};
const detailsForInner = async (company_uuid, website_uuid) => {
    const companyUuid = text(company_uuid);
    const websiteUuid = text(website_uuid);
    let company = null;
    if (companyUuid) {
        const rows = await select("SELECT uuid, website_uuid, stripe_mode FROM companies WHERE uuid = ? AND deleted_at IS NULL LIMIT 1", [companyUuid]);
        company = rows[0] || null;
    }
    /* A company names its organisation; a website uuid is used only without one. */
    const orgUuid = text(company && company.website_uuid) || websiteUuid;
    if (!orgUuid)
        return null;
    const org = await readOrganisation(orgUuid);
    if (!org)
        return null;
    const eventMode = require("./stripeModeContext").current();
    const configured = Boolean(text(org.stripe_default_mode) || text(org.stripe_test_keys) || text(org.stripe_live_keys) || text(company && company.stripe_mode) || eventMode);
    if (!configured)
        return null;
    const mode = modes.resolveMode({
        eventMode,
        companyMode: company && company.stripe_mode,
        defaultMode: org.stripe_default_mode,
        activePublishKey: org.stripe_publish_key,
    });
    return modes.pickSet({ mode, sets: await setsOf(org), active: await activeOf(org) });
};

/** The company's mode and its publishable key, for the customer portal. Never a secret. */
const paymentFor = async (company_uuid) => {
    const rows = await select(
        "SELECT c.stripe_mode, w.stripe_default_mode, w.stripe_test_keys, w.stripe_live_keys, w.stripe_publish_key FROM companies c JOIN website_settings w ON w.uuid = c.website_uuid WHERE c.uuid = ? AND c.deleted_at IS NULL LIMIT 1",
        [text(company_uuid)],
    );
    const row = rows[0];
    if (!row)
        return null;
    const mode = modes.resolveMode({ companyMode: row.stripe_mode, defaultMode: row.stripe_default_mode, activePublishKey: row.stripe_publish_key });
    const sets = { test: await readSet(row.stripe_test_keys), live: await readSet(row.stripe_live_keys) };
    const set = modes.pickSet({ mode, sets, active: { stripe_publish_key: row.stripe_publish_key } });
    return { mode, publish_key: text(set.stripe_publish_key) || null };
};

/** An organisation as the back office's Stripe screen sees it. */
const organisation = async (uuid) => {
    const row = await readOrganisation(uuid);
    if (!row)
        return null;
    const sets = await setsOf(row);
    const active = await activeOf(row);
    const counts = await select(
        `SELECT COALESCE(c.stripe_mode, ?) AS mode, COUNT(*) AS n FROM companies c WHERE c.website_uuid = ? AND c.deleted_at IS NULL GROUP BY COALESCE(c.stripe_mode, ?)`,
        [defaultModeOf(row) || "unset", row.uuid, defaultModeOf(row) || "unset"],
    );
    const byMode = { test: 0, live: 0, unset: 0 };
    for (const c of counts)
        byMode[modes.normalMode(c.mode) || "unset"] += Number(c.n) || 0;
    /* Before any set is saved, the active columns are shown as the set of their own mode. */
    const activeMode = modes.keyFacts(active.stripe_publish_key).mode;
    const asSet = (mode) => sets[mode] || (activeMode === mode
        ? { account_name: active.stripe_account_name, publish_key: active.stripe_publish_key, secret_key: active.stripe_secret_key, webhook_secret: active.stripe_webhook_secret, from_active: true }
        : null);
    const base = text(row.api_url).replace(/\/+$/, "");
    return {
        uuid: row.uuid,
        site: text(row.sub_domain) || text(row.domain),
        default_mode: defaultModeOf(row),
        default_mode_set: Boolean(modes.normalMode(row.stripe_default_mode)),
        sets: {
            test: Object.assign(modes.maskSet("test", asSet("test")), { from_active: Boolean(asSet("test") && asSet("test").from_active) }),
            live: Object.assign(modes.maskSet("live", asSet("live")), { from_active: Boolean(asSet("live") && asSet("live").from_active) }),
        },
        companies: byMode,
        webhook_url: /^https:\/\//i.test(base) ? `${base}/api/payment/webhook/payment-status` : null,
    };
};

/** The decrypted set of a mode (for a save or a check), or {}. */
const storedSet = async (uuid, mode) => {
    const row = await readOrganisation(uuid);
    if (!row)
        return null;
    const sets = await setsOf(row);
    if (sets[mode])
        return sets[mode];
    const active = await activeOf(row);
    if (modes.keyFacts(active.stripe_publish_key).mode === mode) {
        return { account_name: active.stripe_account_name, publish_key: active.stripe_publish_key, secret_key: active.stripe_secret_key, webhook_secret: active.stripe_webhook_secret };
    }
    return {};
};

const audit = async (entry, transaction) => {
    await run(
        `INSERT INTO stripe_mode_audit (uuid, org_uuid, company_uuid, action, mode, from_mode, to_mode, account_id, detail, admin_uuid, admin_email, reason, client_ip, created_at)
         VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
            text(entry.org_uuid) || null, text(entry.company_uuid) || null, text(entry.action), text(entry.mode) || null,
            text(entry.from_mode) || null, text(entry.to_mode) || null, text(entry.account_id) || null,
            entry.detail ? JSON.stringify(entry.detail).slice(0, 4000) : null,
            text(entry.admin_uuid) || null, text(entry.admin_email) || null, text(entry.reason).slice(0, 500) || null, text(entry.client_ip).slice(0, 64) || null,
        ],
        transaction,
    );
};

/** Saves a mode's set; when that mode is the organisation's default, the active columns follow. */
const saveSet = async (uuid, mode, set, actor) => {
    const t = await db().transaction();
    try {
        const row = await readOrganisation(uuid, t, true);
        if (!row)
            throw new Error("Website settings not found.");
        const stored = Object.assign({}, set, { saved_at: new Date().toISOString(), saved_by: text(actor.email) || text(actor.uuid) });
        await run(`UPDATE website_settings SET stripe_${mode}_keys = ? WHERE uuid = ?`, [await writeSet(stored), row.uuid], t);
        const isDefault = defaultModeOf(row) === mode;
        if (isDefault) {
            await run(
                "UPDATE website_settings SET stripe_account_name = ?, stripe_publish_key = ?, stripe_secret_key = ?, stripe_webhook_secret = ? WHERE uuid = ?",
                [text(set.account_name) || null, text(set.publish_key), await encrypt(set.secret_key), await encrypt(set.webhook_secret), row.uuid],
                t,
            );
        }
        if (!modes.normalMode(row.stripe_default_mode) && defaultModeOf(row)) {
            /* The first save makes the mode the active keys were in explicit. */
            await run("UPDATE website_settings SET stripe_default_mode = ? WHERE uuid = ?", [defaultModeOf(row), row.uuid], t);
        }
        if (!defaultModeOf(row)) {
            /* No keys at all before: the first set saved is the default. */
            await run("UPDATE website_settings SET stripe_default_mode = ?, stripe_account_name = ?, stripe_publish_key = ?, stripe_secret_key = ?, stripe_webhook_secret = ? WHERE uuid = ?",
                [mode, text(set.account_name) || null, text(set.publish_key), await encrypt(set.secret_key), await encrypt(set.webhook_secret), row.uuid], t);
        }
        await audit({ org_uuid: row.uuid, action: "keys.saved", mode, account_id: set.account_id, detail: { changed: actor.changed || [], active_updated: isDefault }, admin_uuid: actor.uuid, admin_email: actor.email, reason: actor.reason, client_ip: actor.ip }, t);
        await t.commit();
        return { active_updated: isDefault || !defaultModeOf(row) };
    }
    catch (error) {
        await t.rollback();
        throw error;
    }
};

/**
 * The organisation's default mode (what NEW companies start in). With scope
 * "new", every company still following the old default is pinned to it first,
 * so none of them moves. Existing companies are moved by switchCompany, one by
 * one (the controller), never here.
 */
const setDefault = async (uuid, to, scope, actor) => {
    const t = await db().transaction();
    try {
        const row = await readOrganisation(uuid, t, true);
        if (!row)
            throw new Error("Website settings not found.");
        const sets = await setsOf(row);
        const target = sets[to];
        if (!modes.setComplete(to, target))
            throw new Error(`The ${to} keys are not complete. Save and check them first.`);
        const from = defaultModeOf(row);
        let pinned = 0;
        if (from && from !== to) {
            pinned = affected(await run("UPDATE companies SET stripe_mode = ? WHERE website_uuid = ? AND stripe_mode IS NULL AND deleted_at IS NULL", [from, row.uuid], t));
        }
        /* The active columns are about to hold the new default's keys. Keys of
           the old default that were only ever there are kept as that mode's
           set first - the companies pinned to it still need them. */
        let keptOldKeys = false;
        if (from && from !== to && !sets[from]) {
            const active = await activeOf(row);
            const asSet = { account_name: active.stripe_account_name, publish_key: active.stripe_publish_key, secret_key: active.stripe_secret_key, webhook_secret: active.stripe_webhook_secret };
            if (modes.setComplete(from, asSet)) {
                const kept = Object.assign(asSet, { saved_at: new Date().toISOString(), saved_by: "kept from the active keys when the default changed" });
                await run(`UPDATE website_settings SET stripe_${from}_keys = ? WHERE uuid = ?`, [await writeSet(kept), row.uuid], t);
                keptOldKeys = true;
            }
            else if (pinned > 0) {
                throw new Error(`The ${from} keys in use now are not complete, and ${pinned} compan${pinned === 1 ? "y stays" : "ies stay"} in ${from}. Save the ${from} keys first.`);
            }
        }
        await run(
            "UPDATE website_settings SET stripe_default_mode = ?, stripe_account_name = ?, stripe_publish_key = ?, stripe_secret_key = ?, stripe_webhook_secret = ? WHERE uuid = ?",
            [to, text(target.account_name) || null, text(target.publish_key), await encrypt(target.secret_key), await encrypt(target.webhook_secret), row.uuid],
            t,
        );
        await audit({ org_uuid: row.uuid, action: "default.changed", from_mode: from, to_mode: to, detail: { scope, pinned_to_old_default: pinned, kept_old_keys: keptOldKeys }, admin_uuid: actor.uuid, admin_email: actor.email, reason: actor.reason, client_ip: actor.ip }, t);
        await t.commit();
        return { from, to, pinned };
    }
    catch (error) {
        await t.rollback();
        throw error;
    }
};

let cardColumnsCache = null;
const cardColumns = async () => {
    if (cardColumnsCache)
        return cardColumnsCache;
    const rows = await select("SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cards' ORDER BY ORDINAL_POSITION", []);
    cardColumnsCache = rows.map((r) => r.name).filter((name) => /^[a-z0-9_]+$/i.test(name));
    return cardColumnsCache;
};

/** A company as the switch needs it. */
const companyRow = async (uuid, transaction, lock) => {
    const rows = await select(
        `SELECT c.uuid, c.name, c.website_uuid, c.stripe_mode, c.stripe_token, c.stripe_customer_test, c.stripe_customer_live, c.extra_storage_space, w.stripe_default_mode, w.stripe_publish_key
         FROM companies c LEFT JOIN website_settings w ON w.uuid = c.website_uuid WHERE c.uuid = ? AND c.deleted_at IS NULL LIMIT 1${lock ? " FOR UPDATE" : ""}`,
        [text(uuid)], transaction,
    );
    return rows[0] || null;
};

const effectiveMode = (row) => modes.resolveMode({ companyMode: row.stripe_mode, defaultMode: row.stripe_default_mode, activePublishKey: row.stripe_publish_key });

/** What the switch warns about, for a company and a target mode. */
const companyFacts = async (uuid, to) => {
    const row = await companyRow(uuid);
    if (!row)
        return null;
    const from = effectiveMode(row);
    const [cards] = await select(
        "SELECT (SELECT COUNT(*) FROM cards WHERE company_uuid = ?) AS active, (SELECT COUNT(*) FROM stripe_parked_cards WHERE company_uuid = ? AND parked_mode = ?) AS parked_target",
        [row.uuid, row.uuid, to],
    );
    const [recharge] = await select(
        "SELECT COUNT(*) AS n FROM users WHERE company_uuid = ? AND deleted_at IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(auto_recharge_setting, '$.enabled')) = 'true'",
        [row.uuid],
    );
    const customerInTarget = from === to ? text(row.stripe_token) : text(row[`stripe_customer_${to}`]);
    return {
        company: { uuid: row.uuid, name: text(row.name), website_uuid: row.website_uuid },
        from,
        customer: text(row.stripe_token) || null,
        cardsInTarget: from === to ? Number(cards.active) || 0 : Number(cards.parked_target) || 0,
        cardsNow: Number(cards.active) || 0,
        autoRechargeUsers: Number(recharge.n) || 0,
        extraStorageGb: Number(row.extra_storage_space) || 0,
        customerInTarget: Boolean(customerInTarget),
    };
};

/**
 * Moves a company to another mode, in one transaction: its customer and its
 * cards of the old mode are parked, those of the new mode come back.
 * Nothing is deleted; switching back restores exactly what it had.
 */
const switchCompany = async (uuid, to, actor) => {
    const columns = await cardColumns();
    if (!columns.length)
        throw new Error("The cards table could not be read.");
    const list = columns.map((name) => `\`${name}\``).join(", ");
    const t = await db().transaction();
    try {
        const row = await companyRow(uuid, t, true);
        if (!row)
            throw new Error("Company not found.");
        const from = effectiveMode(row);
        if (from === to) {
            await t.rollback();
            return { from, to, changed: false };
        }
        const parked = await run(
            `INSERT INTO stripe_parked_cards (${list}, parked_mode, parked_at) SELECT ${list}, ?, NOW() FROM cards WHERE company_uuid = ?`,
            [from || "unset", row.uuid], t,
        );
        await run("DELETE FROM cards WHERE company_uuid = ?", [row.uuid], t);
        const restored = await run(`INSERT INTO cards (${list}) SELECT ${list} FROM stripe_parked_cards WHERE company_uuid = ? AND parked_mode = ?`, [row.uuid, to], t);
        await run("DELETE FROM stripe_parked_cards WHERE company_uuid = ? AND parked_mode = ?", [row.uuid, to], t);
        const fromColumn = from === "live" ? "stripe_customer_live" : "stripe_customer_test";
        const toColumn = to === "live" ? "stripe_customer_live" : "stripe_customer_test";
        await run(
            `UPDATE companies SET ${fromColumn} = NULLIF(stripe_token, ''), stripe_token = ${toColumn}, ${toColumn} = NULL, stripe_mode = ? WHERE uuid = ?`,
            [to, row.uuid], t,
        );
        const moved = { cards_parked: affected(parked), cards_restored: affected(restored), customer_restored: Boolean(text(row[toColumn])) };
        await audit({ org_uuid: row.website_uuid, company_uuid: row.uuid, action: "company.switched", from_mode: from, to_mode: to, detail: moved, admin_uuid: actor.uuid, admin_email: actor.email, reason: actor.reason, client_ip: actor.ip }, t);
        await t.commit();
        return Object.assign({ from, to, changed: true }, moved);
    }
    catch (error) {
        await t.rollback();
        throw error;
    }
};

/** The companies of an organisation with their mode, for the Settings tab. */
const companies = async (orgUuid, { search, mode, page, limit }) => {
    const org = await readOrganisation(orgUuid);
    if (!org)
        return null;
    const fallback = defaultModeOf(org) || "unset";
    const where = ["c.website_uuid = ?", "c.deleted_at IS NULL"];
    const args = [org.uuid];
    const words = text(search);
    if (words) {
        where.push("(c.name LIKE ? OR c.uuid = ? OR EXISTS (SELECT 1 FROM users su WHERE su.company_uuid = c.uuid AND su.deleted_at IS NULL AND su.email LIKE ?))");
        args.push(`%${words}%`, words, `%${words}%`);
    }
    const m = modes.normalMode(mode);
    if (m) {
        where.push("COALESCE(c.stripe_mode, ?) = ?");
        args.push(fallback, m);
    }
    const size = Math.min(Math.max(Number(limit) || 25, 1), 200);
    const at = Math.max(Number(page) || 1, 1);
    const [{ total }] = await select(`SELECT COUNT(*) AS total FROM companies c WHERE ${where.join(" AND ")}`, args);
    const rows = await select(
        `SELECT c.uuid, c.name, c.plan_status, c.created_at, c.stripe_mode AS own_mode, COALESCE(c.stripe_mode, ?) AS mode,
                (c.stripe_token IS NOT NULL AND c.stripe_token <> '') AS has_customer,
                c.extra_storage_space,
                (SELECT COUNT(*) FROM cards k WHERE k.company_uuid = c.uuid) AS cards,
                (SELECT COUNT(*) FROM stripe_parked_cards p WHERE p.company_uuid = c.uuid) AS parked_cards,
                (SELECT COUNT(*) FROM users u WHERE u.company_uuid = c.uuid AND u.deleted_at IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(u.auto_recharge_setting, '$.enabled')) = 'true') AS auto_recharge_users,
                (SELECT u2.email FROM users u2 WHERE u2.company_uuid = c.uuid AND u2.deleted_at IS NULL ORDER BY u2.id ASC LIMIT 1) AS first_user_email
         FROM companies c WHERE ${where.join(" AND ")} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
        [fallback, ...args, size, (at - 1) * size],
    );
    return {
        page: at, limit: size, total: Number(total) || 0, totalPages: Math.ceil((Number(total) || 0) / size),
        default_mode: defaultModeOf(org),
        rows: rows.map((r) => ({
            uuid: r.uuid, name: text(r.name), plan_status: text(r.plan_status) || null, created_at: r.created_at,
            mode: modes.normalMode(r.mode), follows_default: !modes.normalMode(r.own_mode),
            has_customer: Boolean(Number(r.has_customer)), cards: Number(r.cards) || 0, parked_cards: Number(r.parked_cards) || 0,
            extra_storage_gb: Number(r.extra_storage_space) || 0, auto_recharge_users: Number(r.auto_recharge_users) || 0,
            first_user_email: text(r.first_user_email) || null,
        })),
    };
};

const auditList = async (orgUuid, { limit }) => {
    const rows = await select(
        `SELECT a.created_at, a.action, a.mode, a.from_mode, a.to_mode, a.company_uuid, c.name AS company_name, a.account_id, a.detail, a.admin_email, a.reason
         FROM stripe_mode_audit a LEFT JOIN companies c ON c.uuid = a.company_uuid WHERE a.org_uuid = ? ORDER BY a.created_at DESC LIMIT ?`,
        [text(orgUuid), Math.min(Math.max(Number(limit) || 50, 1), 500)],
    );
    return rows.map((r) => {
        let detail = null;
        try { detail = r.detail ? JSON.parse(r.detail) : null; } catch (error) { detail = null; }
        return { at: r.created_at, action: r.action, mode: r.mode, from: r.from_mode, to: r.to_mode, company_uuid: r.company_uuid, company_name: text(r.company_name) || null, account_id: r.account_id, detail, by: r.admin_email, reason: r.reason };
    });
};

/**
 * The company whose customer this is (the webhook's lookups): by stripe_token
 * as before, and failing that by the customer it keeps for the mode it is not in.
 */
const findCompanyByCustomer = async (Company, customerId) => {
    const id = text(customerId);
    if (!id)
        return null;
    const found = await Company.findOne({ where: { stripe_token: id } });
    if (found)
        return found;
    try {
        const uuids = await companyUuidsByCustomer(id);
        return uuids.length === 1 ? Company.findOne({ where: { uuid: uuids[0] } }) : null;
    }
    catch (error) {
        return null;
    }
};

/** The companies whose customer is this Stripe id, in any mode (the webhook's lookups). */
async function companyUuidsByCustomer(customerId) {
    const id = text(customerId);
    if (!id)
        return [];
    const rows = await select("SELECT uuid FROM companies WHERE (stripe_customer_test = ? OR stripe_customer_live = ?) AND deleted_at IS NULL", [id, id]);
    return rows.map((r) => r.uuid);
}

module.exports = {
    detailsFor,
    paymentFor,
    organisation,
    storedSet,
    saveSet,
    setDefault,
    companyFacts,
    switchCompany,
    companies,
    audit,
    auditList,
    companyUuidsByCustomer,
    findCompanyByCustomer,
    effectiveMode,
    readOrganisation,
};
