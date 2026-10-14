/* The edits to default-api's own files, on a PATCHED dist/ tree:
 *
 *   STRIPE_MODES_DIST=/path/to/patched/dist node --test test/patched-files.test.cjs
 *
 * getStripeDetails is loaded from the patched CommonHelper with every module it
 * requires replaced by an inert stand-in, except helpers/stripeModeStore: it
 * must ask the store first, return what the store answers, and run its own
 * old code - untouched - when the store answers null. The other edits are
 * checked by what they say and by parsing.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");

const DIST = path.resolve(process.env.STRIPE_MODES_DIST || "");
const at = (rel) => path.join(DIST, rel);
const read = (rel) => fs.readFileSync(at(rel), "utf8");

const asked = [];
let storeAnswer = null;
const storeStub = { detailsFor: async (company, website) => { asked.push([company, website]); return storeAnswer; } };
const legacyRow = { uuid: "org", stripe_account_name: "Old", stripe_publish_key: "pk_test_old", stripe_secret_key: "enc-old", stripe_webhook_secret: "enc-wh" };
const inert = new Proxy(function () {}, {
    get(_t, key) {
        if (key === "then") return undefined;
        if (key === "__esModule") return true;
        if (key === Symbol.toPrimitive) return () => "";
        if (key === Symbol.iterator) return undefined;
        if (key === "default") return inert;
        return inert;
    },
    apply() { return inert; },
    construct() { return inert; },
});
const target = at("helpers/CommonHelper.js");
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === target) {
        if (request === "./stripeModeStore") return storeStub;
        if (/models\/Admin\/Organisation$/.test(request)) return { __esModule: true, default: { findOne: async () => legacyRow } };
        if (/models\/Company$/.test(request)) return { __esModule: true, default: { findOne: async () => null } };
        if (["crypto", "path", "util", "fs", "os", "events", "stream", "buffer"].includes(request)) return realLoad.apply(this, arguments);
        return inert;
    }
    return realLoad.apply(this, arguments);
};
const silence = console.error;

test("getStripeDetails asks the store first and returns what it answers", async () => {
    const CommonHelper = require(target).default;
    CommonHelper.decrypt = async (v) => `plain(${v})`;
    storeAnswer = { stripe_account_name: "A", stripe_publish_key: "pk_live_x", stripe_secret_key: "sk_live_x", stripe_webhook_secret: "whsec_x" };
    assert.deepEqual(await CommonHelper.getStripeDetails("company-1"), storeAnswer);
    assert.deepEqual(asked.pop(), ["company-1", null]);
});

test("when the store answers null, the old code runs exactly as before", async () => {
    const CommonHelper = require(target).default;
    CommonHelper.decrypt = async (v) => `plain(${v})`;
    storeAnswer = null;
    console.error = () => {};
    const answer = await CommonHelper.getStripeDetails(null, "org");
    console.error = silence;
    assert.deepEqual(answer, { stripe_account_name: "Old", stripe_publish_key: "pk_test_old", stripe_secret_key: "plain(enc-old)", stripe_webhook_secret: "plain(enc-wh)" });
});

test("the webhook route runs behind the mode step, and its four customer lookups use the store", () => {
    assert.match(read("routers/paymentRoute.js"), /webhook\/payment-status`, require\("\.\.\/middlewares\/stripeWebhookMode"\)\.default, /);
    const payment = read("controllers/Stripe/PaymentController.js");
    assert.equal((payment.match(/findCompanyByCustomer\(Company_1\.default, /g) || []).length, 4);
    assert.doesNotMatch(payment, /Company_1\.default\.findOne\(\{\s*where: \{ stripe_token: customerId \}/);
});

test("the admin routes are mounted behind the sign-in check; add-stripe-details checks sign-in first", () => {
    assert.match(read("routers/Admin/index.js"), /adminRoute\.use\("\/stripe-modes", AdminMiddleware_1\.default, require\("\.\/stripeModesRoute"\)\.default\);/);
    assert.match(read("routers/Admin/organisationRoute.js"), /"\/add-stripe-details", AdminMiddleware_1\.default, \(0, validator_1\.validate\)/);
    const route = read("routers/Admin/stripeModesRoute.js");
    for (const name of ["organisation", "keys", "check", "default", "companies", "preview", "switch", "audit"])
        assert.match(route, new RegExp(`route\\.post\\("/${name}", \\.\\.\\.guarded\\(`), name);
});

test("user info carries the company's mode and publishable key, never a secret; the companies list its mode", () => {
    const user = read("controllers/UserController.js");
    assert.match(user, /response\["stripe"\] = yield require\("\.\.\/helpers\/stripeModeStore"\)\.paymentFor\(company_uuid\);/);
    const store = read("helpers/stripeModeStore.js");
    const paymentFor = store.slice(store.indexOf("const paymentFor"), store.indexOf("/** An organisation as"));
    assert.match(paymentFor, /return \{ mode, publish_key: /);
    assert.doesNotMatch(paymentFor, /return \{[^}]*secret/);
    assert.match(read("controllers/Admin/CompanyController.js"), /"stripe_mode",\n/);
});
