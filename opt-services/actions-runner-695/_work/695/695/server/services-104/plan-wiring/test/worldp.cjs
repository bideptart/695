/* The world the plan-wiring files run in during the tests. It stands on the
 * numbers tests' world (../../numbers-round-3/test/world3.cjs, which stands on
 * the fax licence tests': the company, the people, the catalogue, the plan
 * overrides, the add-on rows a company holds, the payments helper) and adds
 * what this work looks at:
 *
 *   plans                   `world.plans`: a table that answers the plan
 *                           list's own `where` (an OR at the top level), a
 *                           plan by its id, and is paranoid as the real one is
 *   requests                `world.requests`: a plan asked for at the next
 *                           billing date (request_plans)
 *   the company             the licence world's one company, which can also be
 *                           listed as due for renewal
 *   the payments provider   its library with a tax service that adds no tax,
 *                           so that what is charged is the sum before tax
 *   CommonHelper            THE REAL ONE: its plan pricing and its tax call
 *                           are what the renewal's amount is made of
 *
 * Nothing here opens a database, a socket or a log file.
 */
const Module = require("node:module");

process.env.NUMBERS_ROUND3_DIST = process.env.PLAN_WIRING_DIST || process.env.NUMBERS_ROUND3_DIST;
const W = require("../../numbers-round-3/test/world3.cjs");
const { world, at, stub, asDefault, instance, fits, Op, COMPANY, PLAN, OTHER_PLAN, ADMIN } = W;

const moduleStub = (name, exports) => {
    const filename = require.resolve(name, { paths: [W.DIST] });
    const mod = new Module(filename);
    mod.filename = filename; mod.loaded = true; mod.exports = exports;
    require.cache[filename] = mod;
};
const blank = (value) => value === null || value === undefined;

/* --- plans -------------------------------------------------------------------------- */
const whereFits = (row, where = {}) => Reflect.ownKeys(where).every((key) => {
    if (key === Op.or) return where[key].some((one) => whereFits(row, one));
    if (typeof key === "symbol") throw new Error("the stand-in plans table does not know this top-level operator");
    const wanted = where[key];
    if (wanted && typeof wanted === "object" && !Array.isArray(wanted) && Object.getOwnPropertySymbols(wanted).includes(Op.like)) {
        return String(row[key] || "").includes(String(wanted[Op.like]).replace(/%/g, ""));
    }
    return fits(row[key], wanted);
});
const plansFor = (options = {}) => world.plans.filter((row) => (options.paranoid === false || blank(row.deleted_at)) && whereFits(row, options.where));
const COSTS = () => [
    { type: "MONTHLY", discount: 0, discount_price: 0, original_price: 20, discount_enabled: false },
    { type: "QUARTERLY", discount: 0, discount_price: 0, original_price: 57, discount_enabled: false },
    { type: "SIX_MONTH", discount: 0, discount_price: 0, original_price: 108, discount_enabled: false },
    { type: "YEARLY", discount: 0, discount_price: 0, original_price: 200, discount_enabled: false },
];
const planRow = (extra = {}) => instance(Object.assign({
    uuid: PLAN, plan_name: "Standard", status: "A", show_on_pricing: 1, sort_order: 1, cost: COSTS(), licenses: 50, fax_rate_card_uuid: "rate-card-1",
    features: { plan_features: { messages: { action: { send_sms: true, send_fax: false } }, advance_call_management: { access: { TRANSCRIPTION: false } } } },
    free_calls: 100, credits: 0, call_countries: [], sms_countries: [], fax_countries: [], did_countries: [], deleted_at: null, company_uuid: null,
}, extra));
stub("models/Plan.js", asDefault({
    findOne: async (options) => plansFor(options)[0] || null,
    findAll: async (options) => plansFor(options),
    findAndCountAll: async (options = {}) => {
        world.planQueries.push(options);
        const rows = plansFor(options).sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
        return { count: rows.length, rows: rows.slice(options.offset || 0, (options.offset || 0) + (options.limit || rows.length)) };
    },
}));

/* --- a plan asked for at the next billing date -------------------------------------------- */
stub("models/RequestPlan.js", asDefault({
    findOne: async ({ where }) => world.requests.find((row) => whereFits(row, where)) || null,
    create: async (row) => { const created = Object.assign({ uuid: `request-${world.requests.length + 1}` }, row); world.requests.push(created); return created; },
    update: async (values, { where }) => { const hit = world.requests.filter((row) => whereFits(row, where)); hit.forEach((row) => Object.assign(row, values)); return [hit.length]; },
    destroy: async ({ where }) => { const before = world.requests.length; world.requests = world.requests.filter((row) => !whereFits(row, where)); return before - world.requests.length; },
}));

/* --- seats, the card, sessions ------------------------------------------------------------- */
stub("models/CompanyLicense.js", asDefault({ count: async () => world.revokedSeats, findAll: async () => world.licences, destroy: async () => 0 }));
stub("models/Card.js", asDefault({ findOne: async () => world.card, findAll: async () => (world.card ? [world.card] : []) }));
stub("models/DeviceSecurityModel.js", asDefault({ destroy: async () => 0, update: async () => [0], findOne: async () => null }));

/* --- the company, listed as due for renewal ------------------------------------------------- */
{
    const Company = require(at("models/Company.js")).default;
    Company.findAll = async ({ where }) => {
        const due = where.plan_status[Op.in].includes(world.company.plan_status) && String(world.company.plan_expiration_date).slice(0, 10) <= String(where.plan_expiration_date[Op.lte]);
        return due ? [Object.assign({}, world.company.get({ plain: true }), { DiffDate: 0 })] : [];
    };
}

/* --- the payments provider: a tax service that adds nothing ------------------------------------ */
class FakeStripe {
    constructor(key) {
        this.key = key;
        this.tax = { calculations: { create: async (payload) => {
            if (world.stripe.taxFails) throw world.stripe.taxFails;
            const amount = payload.line_items.reduce((total, line) => total + line.amount, 0);
            world.taxed.push(amount);
            return { id: `taxcalc_${world.taxed.length}`, amount_total: amount, tax_amount_exclusive: 0, currency: "usd" };
        } } };
        this.paymentMethods = { retrieve: async (id) => ({ id, customer: "cus_test", card: { last4: "4242", brand: "visa", exp_month: 12, exp_year: 2030 } }) };
        this.webhooks = { constructEvent: (body) => (Buffer.isBuffer(body) ? JSON.parse(body.toString("utf8")) : (typeof body === "string" ? JSON.parse(body) : body)) };
    }
}
moduleStub("stripe", Object.assign(FakeStripe, { default: FakeStripe, __esModule: true }));

/* --- what the real files pull in and none of this uses ------------------------------------------ */
for (const rel of ["services/CalendarApiService.js", "services/TenantApiService.js", "services/VideoApiService.js", "services/SocketApiService.js", "services/MediaApiService.js",
    "services/CRMApiService.js", "services/alerts/AlertService.js", "services/alerts/QueueAlertService.js", "helpers/authHelper.js"]) stub(rel, {});
stub("utils/logger.js", { Logger: { info: () => {}, warn: () => {}, error: () => {} } });
moduleStub("geoip-lite", { lookup: () => null });
stub("controllers/DID/DidwwControllerOwn.js", asDefault(class DidwwControllerOwn {}));
stub("controllers/AuthController.js", asDefault({}));
/* Every model that has no stand-in above becomes an empty table: the real
   ones would open a database when they are loaded. */
{
    const fs = require("node:fs");
    const path = require("node:path");
    const empty = () => asDefault({ findOne: async () => null, findAll: async () => [], count: async () => 0, create: async (row) => row, update: async () => [0], destroy: async () => 0 });
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js") && !require.cache[full]) stub(path.relative(W.DIST, full), empty());
        }
    };
    walk(at("models"));
}
/* The one event the payment webhook lets through once. */
stub("models/PaymentWebhook.js", asDefault({ create: async (row) => { if (world.webhookEvents.includes(row.event_id)) throw Object.assign(new Error("Validation error"), { name: "SequelizeUniqueConstraintError" }); world.webhookEvents.push(row.event_id); return row; } }));

/* --- the base controller: its answers, and the date a renewal extends a plan to ------------------- */
/* The licence world's stand-in has the two answers. The payment webhook also
   asks it how far a paid period runs; these two are the real file's, word for
   word (a test in patched-plans holds them to it). */
{
    const Base = require(at("controllers/BaseController.js")).default;
    Base.prototype.calculateExpirationDate = function calculateExpirationDate(plan_duration) {
        const expirationDate = new Date(); // Start from the current date
        if (plan_duration == 1) {
            expirationDate.setMonth(expirationDate.getMonth() + 1); // Add 1 month
        }
        else if (plan_duration == 12) {
            expirationDate.setFullYear(expirationDate.getFullYear() + 1); // Add 1 year
        }
        return expirationDate.toISOString().split("T")[0]; // Return the date in 'YYYY-MM-DD' format
    };
}
/* The real paging helper: what a list is answered as. */
delete require.cache[require.resolve(at("utils/paginate.js"))];
/* A notification, recorded. */
stub("controllers/SmsController.js", { SmsController: { sendNotification: async (payload, to, res, req, companyUuid) => { world.notices.push({ type: payload && payload.type, to, companyUuid }); return []; } } });

/* --- CommonHelper: the real one ------------------------------------------------------------------ */
/* Its plan pricing, its cycle names and its tax call are what a renewal's
   amount is made of. Only what would leave the process is replaced. */
delete require.cache[require.resolve(at("helpers/CommonHelper.js"))];
const CommonHelper = require(at("helpers/CommonHelper.js")).default;
CommonHelper.getStripeDetails = async () => world.stripe.details;
CommonHelper.generateUniqueTimeString = async () => `t-${++world.billSerial}`;
CommonHelper.getClientIp = async () => "203.0.113.5";
/* buying an add-on: the card is saved by the payments provider, the days left in the period are the world's */
CommonHelper.saveCard = async () => ({ success: true, customer_id: "cus_test" });
CommonHelper.getCalculatedTaxDetail = async () => ({});
CommonHelper.calculateRemainingAndPlanDays = async () => Object.assign({}, world.period);

/* --- reset ----------------------------------------------------------------------------------- */
const reset = () => {
    W.reset();
    world.plans = [planRow(), planRow({ uuid: OTHER_PLAN, plan_name: "Pro", sort_order: 2, cost: COSTS().map((cost) => Object.assign(cost, { original_price: cost.original_price * 2 })) })];
    world.planQueries = [];
    world.requests = [];
    world.revokedSeats = 0;
    world.licences = [];
    world.card = { uuid: "card-1", company_uuid: COMPANY, user_uuid: ADMIN, payment_method_id: "pm_card_1", is_primary: 1 };
    world.taxed = [];
    world.billSerial = 0;
    world.stripe.taxFails = null;
    Object.assign(world.company, { licenses: 3, plan_uuid: PLAN, plan_duration: 1, is_trial: "N", purchase_plan_detail: null, plan_status: "ACTIVE", plan_expiration_date: "2099-01-01", stripe_token: "cus_test" });
};
reset();

module.exports = Object.assign({}, W, { reset, planRow, COSTS, moduleStub, whereFits, CommonHelper });
