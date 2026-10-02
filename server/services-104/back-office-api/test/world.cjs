/* The world the back-office files run in during the tests. It stands on the
 * plan-wiring tests' world (../../plan-wiring/test/worldp.cjs: the plans
 * table, a plan asked for at the next billing date, the company, its seats,
 * the catalogue, the plan overrides, the add-on rows a company holds, the
 * numbers table, the SMS service, the carrier's library, the real
 * CommonHelper) and adds what the back office looks at:
 *
 *   the database, asked in SQL   config/database's `query`, which answers the
 *                                statements helpers/backOffice writes - the
 *                                companies on each plan, each plan's add-on
 *                                settings, a company's history, the fax lines
 *                                (filtered, ordered and cut to a page, as the
 *                                real database does it), one line by its id,
 *                                which stock rows are fax lines - from small
 *                                tables in memory, and RECORDS every statement
 *                                it is handed
 *   companies                    `world.bo.companies`: the other companies of
 *                                the platform, beside the one the worlds
 *                                underneath have
 *   the archive                  `world.bo.archive`: deleted_did_numbers
 *   the actions table            `world.bo.actions`: admin_company_actions -
 *                                or no such table at all
 *   staff                        models/Admin/Admin: one administrator
 *   the SMS service              the same stand-in, able to fail, to answer
 *                                late, and to answer more than was asked
 *
 * Nothing here opens a database, a socket to another host or a log file.
 */
const path = require("node:path");

process.env.PLAN_WIRING_DIST = process.env.BACK_OFFICE_DIST || process.env.PLAN_WIRING_DIST;
const W = require("../../plan-wiring/test/worldp.cjs");
const { world, at, stub, asDefault, Op, COMPANY, OTHER_COMPANY } = W;

const STAFF = "a0000000-0000-4000-8000-0000000000ad";
const OTHER_STAFF = "a0000000-0000-4000-8000-0000000000ae";
const ORG = "0rg00000-0000-4000-8000-000000000001";
const OTHER_ORG = "0rg00000-0000-4000-8000-000000000002";
const THIRD_COMPANY = "c0000000-0000-4000-8000-000000000003";
const blank = (value) => value === null || value === undefined;
const text = (value) => String(blank(value) ? "" : value).trim();
const when = (value) => (blank(value) ? null : value instanceof Date ? value : new Date(value));

/* --- staff ---------------------------------------------------------------------------- */
/* Two administrators. A row is found by its uuid (the guard) or by its email
   (the sign-in) - and a lookup by something that is not text throws, as the
   real model's does: `where: { uuid: undefined }` is an error there, not "no
   row". The row is the whole row, the hash of the password included. */
const adminRow = (uuid, email) => {
    const row = { adminID: uuid === STAFF ? 1 : 2, uuid, name: "Ops", first_name: "Olive", last_name: "Ops", email, phone: "+12125550001", password: `$2b$10$hashOf${uuid.slice(-2)}NotARealOneButShapedLikeOne`, profile: null, department: "Support", role: "SA", access_permissions: { plans: true }, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" };
    return { uuid, email, password: row.password, dataValues: row, toJSON: () => Object.assign({}, row) };
};
stub("models/Admin/Admin.js", asDefault({
    findOne: async ({ where, attributes }) => {
        world.bo.adminLookups.push({ where, attributes });
        for (const key of Object.keys(where)) if (where[key] === undefined) throw new Error(`WHERE parameter "${key}" has invalid "undefined" value`);
        const found = [adminRow(STAFF, "ops@example.com"), adminRow(OTHER_STAFF, "second@example.com")].find((row) => Object.keys(where).every((key) => row.dataValues[key] === where[key]));
        if (!found) return null;
        if (!Array.isArray(attributes)) return found;
        /* only the columns asked for, as the real model answers */
        const picked = Object.fromEntries(attributes.map((name) => [name, found.dataValues[name]]));
        return Object.assign({}, picked, { dataValues: picked, toJSON: () => Object.assign({}, picked) });
    },
}));

/* --- the tables the statements read ------------------------------------------------------ */
/* Every company there is: the one the worlds underneath have, and the others. */
const companies = () => [
    { uuid: world.company.uuid, name: world.company.name, plan_uuid: world.company.plan_uuid, plan_status: world.company.plan_status, website_uuid: world.company.website_uuid, deleted_at: world.company.deleted_at || null },
    ...world.bo.companies,
];
const isFax = (features) => Array.isArray(features) && features.includes("fax");
/* The fax lines, as the list's own UNION has them. */
const faxLineRows = () => [
    ...world.numbers.filter((row) => row.is_fax_enabled === true || row.is_fax_enabled === 1).map((row) => ({
        uuid: row.uuid, did_number: row.did_number, company_uuid: row.company_uuid, user_uuid: row.user_uuid || null, carrier_id: row.did_id || null,
        added_at: when(row.created_at), released_at: when(row.deleted_at), state: blank(row.deleted_at) ? "live" : "released",
    })),
    ...world.bo.archive.filter((row) => isFax(row.features)).map((row) => ({
        uuid: row.uuid, did_number: row.did_number, company_uuid: row.company_uuid, user_uuid: row.user_uuid || null, carrier_id: row.did_id || null,
        added_at: when(row.created_at), released_at: when(row.deleted_at), state: "gone",
    })),
];
/* A LIKE pattern as the database reads it: % at both ends, a backslash before a letter that means itself. */
const likes = (value, pattern) => String(value || "").toLowerCase().includes(String(pattern).slice(1, -1).replace(/\\(.)/g, "$1").toLowerCase());
const joined = (line) => {
    const company = companies().find((one) => one.uuid === line.company_uuid) || null;
    const person = Object.values(world.users).find((user) => user.uuid === line.user_uuid && user.company_uuid === line.company_uuid) || null;
    return { line, company, person };
};
const faxLinesWhere = (asked) => faxLineRows().map(joined).filter(({ line, company, person }) => {
    if ("org" in asked && !(company && company.website_uuid === asked.org)) return false;
    if ("company" in asked && line.company_uuid !== asked.company) return false;
    if ("state" in asked && line.state !== asked.state) return false;
    if ("search" in asked) {
        const name = person ? [person.first_name, person.last_name].filter((part) => !blank(part)).join(" ") : "";
        const hit = likes(company && company.name, asked.search) || likes(name, asked.search) || ("digits" in asked && likes(String(line.did_number).replace("+", ""), asked.digits));
        if (!hit) return false;
    }
    return true;
});
const STATE_ORDER = { live: 1, released: 2, gone: 3 };

const NO_TABLE = () => Object.assign(new Error("Table 'mcm.admin_company_actions' doesn't exist"), { name: "SequelizeDatabaseError", original: { code: "ER_NO_SUCH_TABLE" } });

{
    const db = require(at("config/database.js")).sequelize;
    const before = db.query;
    db.query = async (sql, options = {}) => {
        const asked = options.replacements || {};
        const record = (name) => { world.bo.statements.push({ name, sql, replacements: asked, type: options.type }); };
        if (/^SELECT c\.plan_uuid, COUNT\(\*\) AS companies_count/.test(sql)) {
            record("plan counts");
            if (world.bo.countsFail) throw world.bo.countsFail;
            const byPlan = new Map();
            for (const company of companies()) {
                if (!blank(company.deleted_at) || !asked.plans.includes(company.plan_uuid)) continue;
                if ("org" in asked) throw new Error("the count of a plan's companies is not narrowed to an organisation");
                const entry = byPlan.get(company.plan_uuid) || { plan_uuid: company.plan_uuid, companies_count: 0, companies_active_count: 0 };
                entry.companies_count += 1;
                entry.companies_active_count += company.plan_status === "ACTIVE" ? 1 : 0;
                byPlan.set(company.plan_uuid, entry);
            }
            /* as the real database hands a SUM back: text */
            return [...byPlan.values()].map((entry) => Object.assign(entry, { companies_active_count: String(entry.companies_active_count) }));
        }
        if (/^SELECT o\.plan_uuid, a\.addon_key, o\.state, o\.override_price FROM addon_plan_overrides o JOIN addon_catalogue a/.test(sql)) {
            record("plan overrides");
            if (world.bo.overridesFail) throw world.bo.overridesFail;
            return world.overrides.filter((row) => asked.plans.includes(row.plan_uuid)).map((row) => {
                const addon = world.catalogue.find((entry) => entry.uuid === row.addon_uuid);
                return addon ? { plan_uuid: row.plan_uuid, addon_key: addon.addon_key, state: row.state, override_price: blank(row.override_price) ? null : String(row.override_price) } : null;
            }).filter(Boolean);
        }
        if (/^SELECT action, admin_email, reason, before_state, after_state, created_at FROM admin_company_actions /.test(sql)) {
            record("history");
            if (world.bo.actions === null) throw NO_TABLE();
            if (world.bo.historyFails) throw world.bo.historyFails;
            return world.bo.actions.filter((row) => row.company_uuid === asked.company).sort((a, b) => b.id - a.id).slice(0, asked.limit);
        }
        if (/^SELECT action FROM admin_company_actions WHERE company_uuid = :company AND action LIKE 'status:%'/.test(sql)) {
            record("last status action");
            if (world.bo.actions === null) throw NO_TABLE();
            return world.bo.actions.filter((row) => row.company_uuid === asked.company && String(row.action).startsWith("status:")).sort((a, b) => b.id - a.id).slice(0, 1).map((row) => ({ action: row.action }));
        }
        if (/^SELECT f\.uuid, f\.did_number, f\.company_uuid, c\.name AS company_name/.test(sql)) {
            record("fax lines");
            if (world.bo.linesFail) throw world.bo.linesFail;
            return faxLinesWhere(asked)
                .sort((a, b) => STATE_ORDER[a.line.state] - STATE_ORDER[b.line.state] || b.line.added_at - a.line.added_at || String(a.line.did_number).localeCompare(String(b.line.did_number)))
                .slice(asked.offset, asked.offset + asked.limit)
                .map(({ line, company, person }) => Object.assign({
                    uuid: line.uuid, did_number: line.did_number, company_uuid: line.company_uuid, company_name: company ? company.name : null, company_plan_uuid: company ? company.plan_uuid : null, user_uuid: line.user_uuid,
                    first_name: person ? person.first_name : null, last_name: person ? person.last_name : null, state: line.state, added_at: line.added_at, released_at: line.released_at, carrier_id: line.carrier_id,
                }, world.bo.extraColumns || {}));
        }
        if (/^SELECT COUNT\(\*\) AS total FROM \(SELECT d\.uuid, d\.did_number/.test(sql)) {
            record("fax lines count");
            if (world.bo.linesFail) throw world.bo.linesFail;
            return [{ total: faxLinesWhere(asked).length }];
        }
        if (/^SELECT f\.did_number, f\.company_uuid FROM \(/.test(sql)) {
            record("one fax line");
            return faxLinesWhere("org" in asked ? { org: asked.org } : {}).filter(({ line }) => line.uuid === asked.uuid).slice(0, 1).map(({ line }) => ({ did_number: line.did_number, company_uuid: line.company_uuid }));
        }
        if (/^SELECT d\.uuid FROM did_numbers d WHERE d\.is_fax_enabled = 1 AND d\.uuid IN \(:uuids\)/.test(sql)) {
            record("stock fax lines");
            if (world.bo.stockFaxFails) throw world.bo.stockFaxFails;
            return faxLineRows().filter((line) => asked.uuids.includes(line.uuid)).map((line) => ({ uuid: line.uuid }));
        }
        return before(sql, options);
    };
}

/* --- models: what the back office asks of them that the worlds underneath do not answer --------- */
{
    const Catalogue = require(at("models/AddonCatalogueEntry.js")).default;
    /* The add-on list: every entry in its order, each with its plan settings. */
    Catalogue.findAndCountAll = async (options = {}) => {
        world.bo.modelReads.push({ model: "AddonCatalogueEntry", options });
        const rows = [...world.catalogue].sort((a, b) => Number(a.sort_order) - Number(b.sort_order)).map((entry) => {
            const row = Object.assign({}, entry, { plan_overrides: world.overrides.filter((override) => override.addon_uuid === entry.uuid).map((override) => ({ uuid: override.uuid, plan_uuid: override.plan_uuid, state: override.state, override_price: override.override_price })) });
            Object.defineProperty(row, "get", { enumerable: false, value: () => Object.assign({}, row) });
            return row;
        });
        return { count: rows.length, rows };
    };
    /* A company's live fax lines "in order": the order asked for is honoured. */
    const Numbers = require(at("models/DIDNumber.js")).default;
    const findAll = Numbers.findAll;
    Numbers.findAll = async (options = {}) => {
        world.bo.modelReads.push({ model: "DIDNumber", options });
        if (world.bo.numbersFail) throw world.bo.numbersFail;
        const rows = await findAll(options);
        return Array.isArray(options.order) && options.order[0] && options.order[0][0] === "created_at" ? [...rows].sort((a, b) => when(a.created_at) - when(b.created_at)) : rows;
    };
    const Held = require(at("models/CompanyAddon.js")).default;
    const heldFindAll = Held.findAll;
    Held.findAll = async (options = {}) => {
        world.bo.modelReads.push({ model: "CompanyAddon", options });
        if (world.bo.heldFail) throw world.bo.heldFail;
        return heldFindAll(options);
    };
    const Licences = require(at("models/CompanyLicense.js")).default;
    const licencesFindAll = Licences.findAll;
    Licences.findAll = async (options = {}) => { if (world.bo.licencesFail) throw world.bo.licencesFail; return licencesFindAll(options); };
    const Requests = require(at("models/RequestPlan.js")).default;
    const requestFindOne = Requests.findOne;
    Requests.findOne = async (options = {}) => { if (world.bo.requestFail) throw world.bo.requestFail; return requestFindOne(options); };
    const catalogueFindOne = Catalogue.findOne;
    Catalogue.findOne = async (options = {}) => { if (world.bo.catalogueFail) throw world.bo.catalogueFail; return catalogueFindOne(options); };
    /* which plans include an add-on: asked once a plan by the renewal's own rule */
    const Overrides = require(at("models/AddonPlanOverride.js")).default;
    const overridesFindAll = Overrides.findAll;
    Overrides.findAll = async (options = {}) => {
        world.bo.modelReads.push({ model: "AddonPlanOverride", options });
        if (world.bo.includedFail && options.where && options.where.state === "INCLUDED") throw world.bo.includedFail;
        return overridesFindAll(options);
    };
}
/* The carrier's key for a company's account: the worlds' own. (The real
   CommonHelper would look the organisation up.) */
W.CommonHelper.getTelnyxDetails = async (companyUuid) => { world.bo.carrierAccounts.push(companyUuid); return world.telnyxDetails; };

/* --- the SMS service: able to fail, to be late, and to say more than it was asked --------------- */
{
    const service = require(at("services/SmsApiService.js"));
    const real = service.SmsApiService.callSmsApi;
    service.SmsApiService.callSmsApi = async (endpoint, method, data, user) => {
        if (endpoint !== "fax/usage" || !world.bo.usage) return real(endpoint, method, data, user);
        world.sms.calls.push({ endpoint, data, user });
        return world.bo.usage(data, user);
    };
}

/* --- reset -------------------------------------------------------------------------------- */
const reset = () => {
    W.reset();
    Object.assign(world.company, { name: "Acme", website_uuid: ORG });
    world.bo = {
        statements: [], modelReads: [], carrierAccounts: [], adminLookups: [],
        companies: [
            { uuid: OTHER_COMPANY, name: "Bolt", plan_uuid: W.PLAN, plan_status: "EXPIRED", website_uuid: ORG, deleted_at: null },
            { uuid: THIRD_COMPANY, name: "Cobalt", plan_uuid: W.OTHER_PLAN, plan_status: "ACTIVE", website_uuid: OTHER_ORG, deleted_at: null },
        ],
        archive: [], actions: [],
        countsFail: null, overridesFail: null, historyFails: null, linesFail: null, stockFaxFails: null, numbersFail: null, heldFail: null, licencesFail: null,
        requestFail: null, catalogueFail: null, includedFail: null,
        extraColumns: null, usage: null,
    };
};
reset();

/* A row of the archive (deleted_did_numbers): a number the nightly job gave back. */
const archived = (extra = {}) => Object.assign({
    uuid: `gone-${world.bo.archive.length + 1}`, company_uuid: COMPANY, did_number: "+12125550190", user_uuid: null, did_id: "21007106-a87a-4b0e-9d5c-3f1e5a9c0b11",
    features: ["fax"], created_at: "2026-08-07T13:16:23Z", deleted_at: "2026-09-07T08:52:33Z",
}, extra);
/* One administrator's action on a company. */
const action = (extra = {}) => Object.assign({
    id: world.bo.actions.length + 1, company_uuid: COMPANY, action: "validity", admin_uuid: STAFF, admin_email: "ops@example.com", reason: "goodwill",
    before_state: JSON.stringify({ plan_expiration_date: "2026-10-05" }), after_state: JSON.stringify({ plan_expiration_date: "2026-11-04" }), created_at: new Date("2026-10-02T12:42:52Z"),
}, extra);

/* The statements the database was handed since the last reset, by name. */
const statements = (name) => world.bo.statements.filter((statement) => !name || statement.name === name);

module.exports = Object.assign({}, W, { reset, archived, action, statements, STAFF, OTHER_STAFF, ORG, OTHER_ORG, THIRD_COMPANY, path });
