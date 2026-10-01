/* The world the patched default-api files run in during the tests: stand-ins
 * for the database models, the carrier, the SMS service and the payments
 * helper, put straight into the module cache. Nothing here opens a database,
 * a socket or a log file.
 *
 * What is NOT a stand-in, because it is what is under test or what the money
 * sums depend on: the patched controllers and helpers themselves, the two fax
 * helpers from earlier rounds, default-api's own billing arithmetic
 * (helpers/CompanyUsageBillingHelper), its add-on arithmetic
 * (helpers/AddonCatalogue) and its permission decision (helpers/permissionTree).
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const DIST = process.env.FAX_LICENCE_DIST;
assert.ok(DIST, "set FAX_LICENCE_DIST to a patched dist directory");
const at = (rel) => path.join(DIST, rel);
const { Op } = require(path.join(DIST, "..", "node_modules", "sequelize"));

const stub = (rel, exports) => {
    const filename = require.resolve(at(rel));
    const mod = new Module(filename);
    mod.filename = filename;
    mod.loaded = true;
    mod.exports = exports;
    require.cache[filename] = mod;
};
const asDefault = (value) => ({ __esModule: true, default: value });

const COMPANY = "c0000000-0000-4000-8000-000000000001";
const OTHER_COMPANY = "c0000000-0000-4000-8000-000000000002";
const ADMIN = "u0000000-0000-4000-8000-00000000000a";
const COLLEAGUE = "u0000000-0000-4000-8000-00000000000b";
const STRANGER = "u0000000-0000-4000-8000-00000000000c";
const PLAN = "p0000000-0000-4000-8000-000000000001";
const OTHER_PLAN = "p0000000-0000-4000-8000-000000000002";
const FAX_LINE = "+12125550100";
const SECOND_LINE = "+12125550101";
const DESTINATION = "+14155550199";
const PERIOD = "2026-10";
const TODAY = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();

const world = {};
let serial = 0;
const nextUuid = (kind) => `${kind}-${String(++serial).padStart(4, "0")}`;

/* --- a model's rows ---------------------------------------------------------- */
const wanted = (value) => {
    if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
        const symbols = Object.getOwnPropertySymbols(value);
        if (symbols.includes(Op.in)) return { any: value[Op.in] };
        if (symbols.includes(Op.ne)) return { not: value[Op.ne] };
        if (symbols.includes(Op.not)) return { not: value[Op.not] };
        if (symbols.includes(Op.or)) return { any: value[Op.or].map((one) => one[Op.eq]) };
        throw new Error("the stand-in does not understand this where clause");
    }
    return Array.isArray(value) ? { any: value } : { is: value };
};
const same = (a, b) => (a === null || a === undefined ? b === null || b === undefined : a === b || String(a) === String(b));
const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => {
    const rule = wanted(value);
    if ("any" in rule) return rule.any.some((one) => same(row[key], one));
    if ("not" in rule) return !same(row[key], rule.not);
    return same(row[key], rule.is);
});
/* A row as a model instance: plain fields, `get`, `update`. */
const instance = (row) => {
    Object.defineProperty(row, "get", { enumerable: false, configurable: true, value: () => Object.assign({}, row) });
    Object.defineProperty(row, "update", { enumerable: false, configurable: true, value: async (values) => Object.assign(row, values) });
    return row;
};
const live = (rows, options = {}) => (options.paranoid === false ? rows : rows.filter((row) => !row.deleted_at));

/* --- reset -------------------------------------------------------------------- */
const faxEntry = (extra = {}) => instance(Object.assign({
    uuid: "addon-fax", addon_key: "fax", name: "Internet fax", price: "10.0000", setup_fee: "0.00", per: "number",
    max_qty: 0, purchasable: 1, reason: null, entitlement_key: "messages.action.send_fax", grants: null, status: "A", sort_order: 10,
}, extra));
const otherEntry = (extra = {}) => instance(Object.assign({
    uuid: "addon-copilot", addon_key: "ai-copilot", name: "AI Copilot", price: "10.0000", setup_fee: "0.00", per: "seat",
    max_qty: 500, purchasable: 1, reason: null, entitlement_key: "advance_call_management.access.TRANSCRIPTION", grants: null, status: "A", sort_order: 1,
}, extra));
const heldRow = (extra = {}) => instance(Object.assign({
    uuid: nextUuid("held"), company_uuid: COMPANY, user_uuid: ADMIN, addon_id: "fax", name: "Internet fax", qty: 1,
    unit_price: "10.0000", setup_fee: "0.00", per: "number", entitlement_key: "messages.action.send_fax",
    status: "ACTIVE", starts_at: "2026-09-01", ends_at: null, charge_token: "pi_test",
}, extra));
/* A number row. Saving it runs what the real model's beforeSave hook runs -
   default-api's own lib/numberOwner - so the owner columns follow the person,
   as they do on the real table. */
const { ownerFromRouting } = require(at("lib/numberOwner.js"));
const lineRowOf = (extra = {}) => {
    const row = instance(Object.assign({
        uuid: nextUuid("did"), company_uuid: COMPANY, did_number: FAX_LINE, is_fax_enabled: true, user_uuid: ADMIN, created_by: ADMIN,
        monthly_cost: 0, deleted_at: null, created_at: "2026-09-01", forward_call_actions: null, type: "P", owner_type: null, owner_uuid: null,
    }, extra));
    Object.defineProperty(row, "save", { enumerable: false, configurable: true, value: async () => {
        world.did.saved.push(row.uuid);
        if (world.did.saveFails) throw world.did.saveFails;
        Object.assign(row, ownerFromRouting(row.forward_call_actions, row.user_uuid));
        return row;
    } });
    return row;
};

const reset = () => {
    world.company = instance({
        uuid: COMPANY, credits: 0, amount: 10, plan_uuid: PLAN, plan_duration: 1, plan_expiration_date: "2099-01-01",
        db_name: "mcm_test", is_trial: "N", plan_status: "ACTIVE", allow_fax_countries: [{ country_code_iso2: "US" }],
        plan_features: { messages: { action: { send_sms: true } } }, stripe_token: "cus_test",
        address: "1 Test St", city: "Columbus", state: "OH", postal_code: "43004", country: "US",
    });
    world.users = {
        [ADMIN]: { uuid: ADMIN, company_uuid: COMPANY, first_name: "Ada", last_name: "Admin", site_uuid: "site-1" },
        [COLLEAGUE]: { uuid: COLLEAGUE, company_uuid: COMPANY, first_name: "Cole", last_name: "League", site_uuid: null },
        [STRANGER]: { uuid: STRANGER, company_uuid: OTHER_COMPANY, first_name: "Sam", last_name: "Stranger", site_uuid: null },
    };
    world.catalogue = [faxEntry(), otherEntry()];
    world.overrides = [];
    world.held = [];
    world.numbers = [];
    world.bills = [];
    world.period = { remainingDays: 30, planDays: 30 };
    world.rate = { rate: 0.007, alpha2code: "US" };
    /* Who may do what: null is the account owner (everything). Otherwise the
       keys the caller's role tree holds. */
    world.permissions = null;
    world.permissionCheckFails = false;
    world.telnyx = { orders: [], releases: [], orderFails: null, releaseFails: null, orderId: "order-1", numberId: "1293384261075731499" };
    world.telnyxDetails = { telnyx_api_key: "key-for-tests", telnyx_fax_connection_id: "conn-1" };
    world.did = { created: [], createFails: null, saved: [], saveFails: null, bulkUpdates: [] };
    world.sms = {
        calls: [], used: new Map(), claimFails: null, claimAnswer: null, releaseFails: null,
        send: (data) => ({ faxId: "fax-1", status: "queued", pageCount: data.pageCount }),
        usage: (data) => ({ period: data.period || PERIOD, lines: [] }),
    };
    world.reserveCalls = []; world.rollbackCalls = [];
    world.payments = []; world.cards = {};
    world.lock = { asked: [], released: [], heldElsewhere: false, throws: null, answer: undefined };
    world.transactions = { committed: 0, rolledBack: 0 };
    world.billingCreateFails = null;
};
reset();

/* --- the database ------------------------------------------------------------- */
const snapshot = () => ({
    held: world.held.map((row) => ({ row, values: Object.assign({}, row) })),
    bills: world.bills.slice(),
    company: Object.assign({}, world.company),
    numbers: world.numbers.slice(),
});
const restore = (saved) => {
    world.held = saved.held.map(({ row, values }) => Object.assign(row, values));
    world.bills = saved.bills;
    Object.assign(world.company, saved.company);
    world.numbers = saved.numbers;
};
const handle = () => ({
    LOCK: { UPDATE: "UPDATE" },
    commit: async () => { world.transactions.committed += 1; },
    rollback: async () => { world.transactions.rolledBack += 1; },
});
stub("config/database.js", {
    sequelize: {
        /* A managed transaction really is all or nothing here: what the work
           wrote is put back if it throws. */
        transaction: async (work) => {
            if (typeof work !== "function") return handle();
            const saved = snapshot();
            try {
                const result = await work(handle());
                world.transactions.committed += 1;
                return result;
            } catch (error) {
                restore(saved);
                world.transactions.rolledBack += 1;
                throw error;
            }
        },
        query: async (sql, options = {}) => {
            const name = options.replacements && options.replacements.name;
            if (/GET_LOCK/.test(sql)) {
                world.lock.asked.push(name);
                if (world.lock.throws) throw world.lock.throws;
                if (world.lock.answer !== undefined) return [{ got: world.lock.answer }];
                return [{ got: world.lock.heldElsewhere ? 0 : 1 }];
            }
            if (/RELEASE_LOCK/.test(sql)) { world.lock.released.push(name); return [{ freed: 1 }]; }
            return [];
        },
    },
});

/* --- the models --------------------------------------------------------------- */
stub("models/Company.js", asDefault({
    findOne: async ({ where }) => (where.uuid === world.company.uuid ? world.company : null),
    update: async (values, { where }) => { if (where.uuid === world.company.uuid) Object.assign(world.company, values); return [1]; },
}));
stub("models/User.js", asDefault({
    findOne: async ({ where }) => Object.values(world.users).find((user) => matches(user, where)) || null,
    findAll: async ({ where }) => Object.values(world.users).filter((user) => matches(user, where)),
    update: async (values, { where }) => { const hit = Object.values(world.users).filter((user) => matches(user, where)); hit.forEach((user) => Object.assign(user, values)); return [hit.length]; },
}));
stub("models/DIDNumber.js", asDefault({
    findOne: async (options) => live(world.numbers, options).find((row) => matches(row, options.where)) || null,
    findAll: async (options) => live(world.numbers, options).filter((row) => matches(row, options.where)),
    count: async (options) => live(world.numbers, options).filter((row) => matches(row, options.where)).length,
    findAndCountAll: async () => ({ rows: [], count: 0 }),
    /* A bulk update: it writes what it is given, to the rows it matches. */
    update: async (values, { where }) => {
        const hit = world.numbers.filter((row) => !row.deleted_at && matches(row, where));
        world.did.bulkUpdates.push({ values, where, rows: hit.map((row) => row.uuid) });
        hit.forEach((row) => Object.assign(row, values));
        return [hit.length];
    },
    create: async (row) => {
        world.did.created.push(row);
        if (world.did.createFails) throw world.did.createFails;
        if (world.numbers.some((existing) => !existing.deleted_at && existing.did_number === row.did_number)) {
            throw Object.assign(new Error("Duplicate entry for key 'uq_did_numbers_active_number'"), { name: "SequelizeUniqueConstraintError" });
        }
        const created = lineRowOf(Object.assign({ deleted_at: null }, row));
        world.numbers.push(created);
        return created;
    },
}));
stub("models/AddonCatalogueEntry.js", asDefault({
    findOne: async ({ where }) => world.catalogue.find((row) => matches(row, where)) || null,
    findAll: async ({ where } = {}) => world.catalogue.filter((row) => matches(row, where || {})),
}));
stub("models/AddonPlanOverride.js", asDefault({
    findOne: async ({ where }) => world.overrides.find((row) => matches(row, where)) || null,
    findAll: async ({ where }) => world.overrides.filter((row) => matches(row, where)),
}));
stub("models/CompanyAddon.js", asDefault({
    findOne: async ({ where }) => world.held.find((row) => matches(row, where)) || null,
    findAll: async ({ where }) => world.held.filter((row) => matches(row, where)),
    count: async ({ where }) => world.held.filter((row) => matches(row, where)).length,
    create: async (row) => { const created = heldRow(Object.assign({ charge_token: null }, row, { uuid: nextUuid("held") })); world.held.push(created); return created; },
    update: async (values, { where }) => { const hit = world.held.filter((row) => matches(row, where)); hit.forEach((row) => Object.assign(row, values)); return [hit.length]; },
}));
stub("models/Billing.js", asDefault({
    findOne: async () => null,
    create: async (row) => { if (world.billingCreateFails) throw world.billingCreateFails; world.bills.push(row); return row; },
}));
stub("models/Card.js", asDefault({ findOne: async ({ where }) => world.cards[where.uuid] && world.cards[where.uuid].company_uuid === where.company_uuid ? world.cards[where.uuid] : null }));
stub("models/Plan.js", asDefault({ findOne: async () => ({ fax_rate_card_uuid: "rate-card-1" }) }));
stub("models/WebhookModel.js", asDefault({ create: async () => ({}) }));
stub("models/Admin/SmsRate.js", asDefault({ findOne: async () => world.rate }));
stub("models/Admin/DidCountryModel.js", asDefault({ findOne: async () => null, findAndCountAll: async () => ({ rows: [], count: 0 }) }));

/* --- the carrier -------------------------------------------------------------- */
class TelnyxSearchError extends Error {
    constructor(status, message) { super(message); this.name = "TelnyxSearchError"; this.status = status; }
}
stub("services/TelnyxService.js", {
    TelnyxService: {
        buyFaxDidNumber: async (requestData, companyUuid) => {
            /* Slow enough that two requests started together overlap. */
            await new Promise((resolve) => setImmediate(resolve));
            world.telnyx.orders.push([requestData, companyUuid]);
            if (world.telnyx.orderFails) throw world.telnyx.orderFails;
            return { id: world.telnyx.orderId, phone_numbers: world.telnyx.numberId ? [{ id: world.telnyx.numberId, phone_number: requestData.did_number }] : [{ phone_number: requestData.did_number }] };
        },
        releaseFaxDidNumber: async (carrierId, companyUuid) => {
            world.telnyx.releases.push([carrierId, companyUuid]);
            if (world.telnyx.releaseFails) throw world.telnyx.releaseFails;
        },
        reserveFaxDidNumber: async () => { throw new Error("nothing in these tests reserves a number"); },
        availableDidNumbers: async () => [],
    },
});

/* --- the SMS service ---------------------------------------------------------- */
class SmsApiError extends Error {
    constructor(message, statusCode) { super(message); this.statusCode = statusCode; this.service = "SMS"; this.name = "SmsApiError"; }
}
const smsEnvelope = (message, result) => ({ status: 200, data: { success: true, data: { message, result } } });
const usedKey = (line, period) => `${line}|${period}`;
stub("services/SmsApiService.js", {
    SmsApiService: {
        /* The allowance as docs/FAX-LICENCE-MODEL.md states it: per line, per
           month, `free + charged = pages`, `remaining = max(included - used, 0)`. */
        callSmsApi: async (endpoint, method, data, user) => {
            world.sms.calls.push({ endpoint, data, user });
            if (endpoint === "fax/allowance/claim") {
                if (world.sms.claimFails) throw world.sms.claimFails;
                if (world.sms.claimAnswer) return smsEnvelope("Success", world.sms.claimAnswer(data));
                const period = data.period || PERIOD;
                const used = world.sms.used.get(usedKey(data.line, period)) || 0;
                const free = Math.min(data.pages, Math.max(data.included - used, 0));
                world.sms.used.set(usedKey(data.line, period), used + free);
                return smsEnvelope("Success", { free, charged: data.pages - free, used: used + free, remaining: Math.max(data.included - used - free, 0), period });
            }
            if (endpoint === "fax/allowance/release") {
                if (world.sms.releaseFails) throw world.sms.releaseFails;
                const used = Math.max((world.sms.used.get(usedKey(data.line, data.period)) || 0) - data.pages, 0);
                world.sms.used.set(usedKey(data.line, data.period), used);
                return smsEnvelope("Success", { used, period: data.period });
            }
            if (endpoint === "fax/send") return smsEnvelope("Fax queued", world.sms.send(data));
            if (endpoint === "fax/usage") return smsEnvelope("Success", world.sms.usage(data));
            throw new Error(`unexpected SMS service call: ${endpoint}`);
        },
    },
    SmsApiError,
});

/* --- everything else ---------------------------------------------------------- */
stub("helpers/CommonHelper.js", asDefault({
    sanitizePhoneNumber: (value) => { const d = String(value || "").replace(/\D/g, ""); if (!d) return null; if (!/^\d{10,14}$/.test(d)) throw new Error("Please enter a valid phone number"); return `+${d}`; },
    getTelnyxDetails: async () => world.telnyxDetails,
    advanceNumberFilter: async (num) => { const n = String(num).replace("+", ""); return n ? [n] : []; },
    generateUniqueTimeString: async () => "t-1",
    getClientIp: async () => "203.0.113.5",
    calculateRemainingAndPlanDays: async () => Object.assign({}, world.period),
    getStripeDetails: async () => ({ stripe_secret_key: "" }),
    saveCard: async () => ({ success: true, customer_id: "cus_test" }),
    getCalculatedTaxDetail: async () => ({}),
}));
stub("helpers/stripeHelper.js", {
    createPaymentIntent: async (cents, currency, customer, paymentMethod, metadata, companyUuid) => {
        world.payments.push({ cents, currency, customer, paymentMethod, metadata, companyUuid });
        return { success: true, data: { id: "pi_test_1", client_secret: "pi_test_1_secret_x", status: "succeeded" } };
    },
});
stub("services/PermissionTreeService.js", asDefault({
    decide: async (auth, key) => {
        if (world.permissionCheckFails) throw new Error("role table unreadable");
        if (world.permissions === null) return { decision: { ok: true, reason: "owner" }, context: {} };
        return world.permissions.includes(key)
            ? { decision: { ok: true, reason: "granted" }, context: {} }
            : { decision: { ok: false, reason: "missing", message: "You do not have permission to do this." }, context: {} };
    },
}));
stub("controllers/DID/DidController.js", asDefault({ getToNumberData: async () => ({}) }));
const sendSuccess = (res, message = "Success", data = null, statusCode = 200) => {
    const body = { success: true, data: { message } };
    if (data) body.data.result = data;
    return res.status(statusCode).json(body);
};
const sendError = (res, message, data = null, statusCode = 422) => res.status(statusCode).json(data ? { success: false, message, data } : { success: false, message });
stub("controllers/BaseController.js", asDefault(class BaseController {
    sendSuccess(res, message, data, statusCode) { return sendSuccess(res, message, data, statusCode); }
    sendError(res, message, data, statusCode) { return sendError(res, message, data, statusCode); }
}));
/* The router's error wrapper, as default-api's own answers an error: the
   status the error carries (422 without one) and its message. */
const catchErrors = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((err) => sendError(res, err.message, null, Number(err.statusCode || err.status || 422)));
stub("helpers/responseHelper.js", { sendSuccess, sendError, catchErrors });
stub("utils/paginate.js", { paginate: async () => ({}) });

/* default-api's own billing arithmetic, with its two entry points recorded. */
const Billing = require(at("helpers/CompanyUsageBillingHelper.js")).default;
const realReserve = Billing.reserve.bind(Billing);
const realRollback = Billing.rollback.bind(Billing);
Billing.reserve = async (...args) => { world.reserveCalls.push(args); return realReserve(...args); };
Billing.rollback = async (...args) => { world.rollbackCalls.push(args); return realRollback(...args); };

const res = () => {
    const out = { statusCode: 200, body: null };
    out.status = (code) => { out.statusCode = code; return out; };
    out.json = (body) => { out.body = body; return out; };
    out.send = out.json;
    return out;
};
/* What was written with console.error while `work` ran, one entry per call. */
const errorLines = async (work) => {
    const lines = [];
    const { error } = console;
    console.error = (...parts) => lines.push(parts.map(String).join(" "));
    try { await work(); } finally { console.error = error; }
    return lines;
};
const balances = () => ({ credits: world.company.credits, wallet: world.company.amount });
const withEnv = async (values, work) => {
    const saved = {};
    for (const [key, value] of Object.entries(values)) {
        saved[key] = process.env[key];
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    try { return await work(); } finally {
        for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
};

module.exports = {
    DIST, at, stub, asDefault, world, reset, res, errorLines, balances, withEnv, catchErrors,
    faxEntry, otherEntry, heldRow, lineRowOf, instance, SmsApiError, TelnyxSearchError, smsEnvelope,
    COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER, PLAN, OTHER_PLAN, FAX_LINE, SECOND_LINE, DESTINATION, PERIOD, TODAY,
};
