/* The patched default-api files themselves, loaded from a dist/ tree.
 *
 *   FAX_RULES_DIST=/path/to/dist node --test test/patched-dist.test.cjs
 *
 * apply-fax-purchase-rules.sh copies the live dist/, patches the copy, and runs
 * this against it before it touches the real one. Models, Stripe and the
 * carrier are replaced by stand-ins put straight into the module cache, so
 * nothing here opens a database or a socket.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const DIST = process.env.FAX_RULES_DIST;
assert.ok(DIST, "set FAX_RULES_DIST to a patched dist directory");
const at = (rel) => path.join(DIST, rel);

const stub = (rel, exports) => {
    const filename = require.resolve(at(rel));
    const mod = new Module(filename);
    mod.filename = filename;
    mod.loaded = true;
    mod.exports = exports;
    require.cache[filename] = mod;
};
const asDefault = (value) => ({ __esModule: true, default: value });

/* --- stand-ins ------------------------------------------------------------ */
const COMPANY = "c0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";
const BUYER = "u0000000-0000-4000-8000-00000000000a";
const COLLEAGUE = "u0000000-0000-4000-8000-00000000000b";
const STRANGER = "u0000000-0000-4000-8000-00000000000c";
const PACKAGE = "p0000000-0000-4000-8000-000000000001";

const world = { company: null, payments: [], reservations: [], searches: [], senderDid: null, charged: 0, refunded: 0, sent: 0 };
const reset = () => {
    world.company = { uuid: COMPANY, is_trial: "N", plan_status: "ACTIVE", plan_duration: 1, plan_expiration_date: "2099-01-01" };
    world.payments = []; world.reservations = []; world.searches = [];
    world.senderDid = { company_uuid: COMPANY, did_number: "+12125550100", is_fax_enabled: true, user_uuid: BUYER };
    world.charged = 0; world.refunded = 0; world.sent = 0;
};
const users = {
    [BUYER]: { uuid: BUYER, company_uuid: COMPANY },
    [COLLEAGUE]: { uuid: COLLEAGUE, company_uuid: COMPANY },
    [STRANGER]: { uuid: STRANGER, company_uuid: OTHER },
};

stub("models/Company.js", asDefault({ findOne: async () => world.company }));
stub("models/User.js", asDefault({ findOne: async ({ where }) => users[where.uuid] || null }));
/* The sender lookup is the one scoped to a company; the "is this number
   already somebody's" lookups are not. */
stub("models/DIDNumber.js", asDefault({
    findOne: async ({ where }) => (where.company_uuid ? world.senderDid : null),
    findAndCountAll: async () => ({ rows: [], count: 0 }),
}));
stub("models/Plan.js", asDefault({ findOne: async () => ({ fax_rate_card_uuid: "rate-card-1" }) }));
stub("models/WebhookModel.js", asDefault({ create: async () => ({}) }));
stub("models/Admin/SmsRate.js", asDefault({ findOne: async () => ({ rate: 0.007, alpha2code: "US" }) }));
stub("models/Admin/DidCountryModel.js", asDefault({
    findOne: async () => ({
        uuid: PACKAGE, country_code_iso2: "US", country_name: "United States",
        local: { cost: 10, setupFee: 0.79, isAvailable: true }, toll_free: { cost: 20, setupFee: 1, isAvailable: true },
    }),
    findAndCountAll: async () => ({ rows: [], count: 0 }),
}));
stub("services/TelnyxService.js", {
    TelnyxService: {
        reserveFaxDidNumber: async (number) => { world.reservations.push(number); return { id: "res-1" }; },
        availableDidNumbers: async (body) => { world.searches.push(body); return []; },
    },
});
stub("helpers/CommonHelper.js", asDefault({
    sanitizePhoneNumber: (value) => { const d = String(value || "").replace(/\D/g, ""); return d ? `+${d}` : ""; },
    safeParseJSON: (value, fallback) => (value && typeof value === "object" ? value : fallback),
    calculateRemainingAndPlanDays: async () => ({ remainingDays: 15, planDays: 30 }),
    calculateDeductCost: async (cost, planDays, remainingDays) => Number(((cost / planDays) * remainingDays).toFixed(2)),
    saveCard: async () => ({ success: true, customer_id: "cus_1" }),
    getClientIp: async () => "203.0.113.5",
    getTelnyxDetails: async () => ({ telnyx_api_key: "k", telnyx_fax_connection_id: "c" }),
    advanceNumberFilter: async () => ["1"],
}));
stub("helpers/stripeHelper.js", {
    createPaymentIntent: async (amount, currency, customer, paymentMethod, metadata) => {
        world.payments.push({ amount, metadata });
        return { success: true, data: { status: "requires_capture", client_secret: "secret_x" } };
    },
});
stub("helpers/CompanyUsageBillingHelper.js", asDefault({
    normalizeCharge: (value) => Number(value.toFixed(4)),
    reserve: async (company, cost) => { world.charged += 1; return { totalCharge: cost, creditsDeducted: 0, walletDeducted: cost, creditsRemaining: 0 }; },
    rollback: async () => { world.refunded += 1; },
}));
stub("services/SmsApiService.js", {
    SmsApiService: { callSmsApi: async () => { world.sent += 1; return { data: { success: true, data: { message: "Fax queued" } } }; } },
    SmsApiError: class SmsApiError extends Error {},
});
stub("controllers/DID/DidController.js", asDefault({ getToNumberData: async () => ({}) }));
/* BaseController pulls in mail, the database and half the helpers. Only its
   three answer methods are used here. */
stub("controllers/BaseController.js", asDefault(class BaseController {
    sendSuccess(res, message = "Success", data = null, statusCode = 200) { return res.status(statusCode).json({ success: true, data: { message, result: data } }); }
    sendError(res, message, data = null, statusCode = 422) { return res.status(statusCode).json({ success: false, message }); }
}));
stub("utils/paginate.js", { paginate: async () => ({}) });
/* A tree that also carries the fax licence patch (MCM_FAX_LICENCE_V1,
   apply-fax-licence.sh) asks, on every send, what the company's licence
   includes. Here it includes nothing and limits nothing, which is the send
   these tests were written for; that patch has its own tests in
   ../../fax-licence/test/. */
const LICENSED = require("node:fs").existsSync(at("helpers/faxLicenceStore.js"));
if (LICENSED) {
    stub("helpers/faxLicenceStore.js", {
        configForCompany: async () => ({ on_sale: false, reason: null, price: null, setup_fee: null, included_pages: null, max_pages_per_fax: null, max_lines: null }),
    });
}

const FaxController = require(at("controllers/FaxController.js")).default;
const fax = new FaxController();

const res = () => {
    const out = { statusCode: 200, body: null };
    out.status = (code) => { out.statusCode = code; return out; };
    out.json = (body) => { out.body = body; return out; };
    out.send = out.json;
    return out;
};
const buyRequest = (overrides = {}) => ({
    auth: { company_uuid: COMPANY, uuid: BUYER, site_uuid: "" },
    headers: {},
    body: {
        did_number: "+12125550100", country_name: "United States", country_iso: "US", package_uuid: PACKAGE,
        did_type: "L", payment_method_id: "pm_1", features: ["fax"], ...overrides,
    },
});
const refuses = async (work, status, text) => {
    await assert.rejects(work, (error) => {
        assert.equal(error.statusCode, status, `${error.statusCode}: ${error.message}`);
        assert.match(error.message, text);
        return true;
    });
};

/* --- using a line: the line is the licence ---------------------------------- */

const sendRequest = (who = BUYER) => ({
    auth: { company_uuid: COMPANY, uuid: who },
    body: { from: "+12125550100", to: "+14155550199", mediaUrl: "https://api.example.invalid/x.pdf", pageCount: 3 },
});

test("the person a fax line is assigned to can send from it, and is charged once", async () => {
    reset();
    const out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual([world.charged, world.sent, world.refunded], [1, 1, 0]);
    assert.equal(out.body.data.fax_details.page_count, 3);
});

test("a colleague cannot send from somebody else's fax line, and nothing is charged", async () => {
    reset();
    const out = res();
    await fax.sendFax(sendRequest(COLLEAGUE), out);
    assert.equal(out.statusCode, 403);
    assert.match(out.body.error.message, /not assigned to you/);
    assert.deepEqual([world.charged, world.sent], [0, 0]);
});

test("a fax line assigned to nobody cannot be sent from", async () => {
    reset();
    world.senderDid.user_uuid = null;
    const out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 403);
    assert.deepEqual([world.charged, world.sent], [0, 0]);
});

test("a number that is not this company's, or not a fax line, is still refused first", async () => {
    reset();
    world.senderDid = null;
    let out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 403);
    assert.match(out.body.error.message, /not on this account/);
    reset();
    world.senderDid.is_fax_enabled = false;
    out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 422);
    assert.equal(world.charged, 0);
});

/* --- the purchase ---------------------------------------------------------- */

test("a US local fax number can be bought, and the charge is the server's own sum", async () => {
    reset();
    const out = res();
    await fax.buyFaxDidNumber(buyRequest(), out);
    assert.equal(out.statusCode, 200);
    assert.equal(world.payments.length, 1);
    assert.equal(world.payments[0].amount, 579, "prorated $5.00 + $0.79 setup, in cents");
    assert.equal(world.payments[0].metadata.is_fax_enabled, "true");
    assert.equal(world.payments[0].metadata.did_type, "L");
});

test("a toll-free fax number is refused before any card is touched", async () => {
    reset();
    await refuses(fax.buyFaxDidNumber(buyRequest({ did_type: "T" }), res()), 422, /United States local numbers only/);
    await refuses(fax.buyFaxDidNumber(buyRequest({ did_number: "+18005550100" }), res()), 422, /United States local numbers only/);
    assert.equal(world.payments.length, 0);
});

test("a number in another country is refused", async () => {
    reset();
    await refuses(fax.buyFaxDidNumber(buyRequest({ country_iso: "CA" }), res()), 422, /United States local numbers only/);
    await refuses(fax.buyFaxDidNumber(buyRequest({ did_number: "+442071234567", country_iso: "US" }), res()), 422, /United States local numbers only/);
    assert.equal(world.payments.length, 0);
});

test("a trial company and an expired plan cannot buy", async () => {
    reset();
    world.company.is_trial = "Y";
    await refuses(fax.buyFaxDidNumber(buyRequest(), res()), 403, /trial/);
    reset();
    world.company.plan_status = "EXPIRED";
    await refuses(fax.buyFaxDidNumber(buyRequest(), res()), 403, /renewed/);
    assert.equal(world.payments.length, 0);
});

test("the person the line is for is carried on the payment", async () => {
    reset();
    await fax.buyFaxDidNumber(buyRequest({ assign_to_user_uuid: COLLEAGUE }), res());
    assert.equal(world.payments[0].metadata.did_assign_user_uuid, COLLEAGUE);
    assert.equal(world.payments[0].metadata.user_uuid, BUYER, "the buyer is still the buyer");
});

test("with nobody named, the payment names nobody and the buyer keeps the number", async () => {
    reset();
    await fax.buyFaxDidNumber(buyRequest(), res());
    assert.equal(world.payments[0].metadata.did_assign_user_uuid, "");
    const { ownerOfPurchasedNumber } = require(at("helpers/faxPurchaseRules.js"));
    assert.equal(ownerOfPurchasedNumber(world.payments[0].metadata, BUYER), BUYER);
});

test("a line cannot be bought for somebody in another company, or for nobody real", async () => {
    reset();
    await refuses(fax.buyFaxDidNumber(buyRequest({ assign_to_user_uuid: STRANGER }), res()), 422, /not on this account/);
    await refuses(fax.buyFaxDidNumber(buyRequest({ assign_to_user_uuid: "u0000000-0000-4000-8000-0000000000ff" }), res()), 422, /not on this account/);
    assert.equal(world.payments.length, 0);
});

/* --- the steps before the purchase ---------------------------------------- */

test("reserving holds a US local number for a company that may buy", async () => {
    reset();
    const out = res();
    await fax.reserveFaxDidNumber({ auth: { company_uuid: COMPANY, uuid: BUYER }, body: { did_number: "+12125550100" } }, out);
    assert.equal(out.statusCode, 200);
    assert.deepEqual(world.reservations, ["+12125550100"]);
});

test("nothing is reserved with the carrier for a number or a company that could not buy it", async () => {
    reset();
    const auth = { company_uuid: COMPANY, uuid: BUYER };
    await refuses(fax.reserveFaxDidNumber({ auth, body: { did_number: "+18885550100" } }, res()), 422, /United States local/);
    await refuses(fax.reserveFaxDidNumber({ auth, body: { did_number: "+33123456789" } }, res()), 422, /United States local/);
    world.company.is_trial = "Y";
    await refuses(fax.reserveFaxDidNumber({ auth, body: { did_number: "+12125550100" } }, res()), 403, /trial/);
    assert.deepEqual(world.reservations, []);
});

test("the number search only searches what is sold", async () => {
    reset();
    const auth = { company_uuid: COMPANY, uuid: BUYER };
    let out = res();
    await fax.forFaxAvailableDidNumbers({ auth, body: { country_code: "US", number_type: "toll_free" } }, out);
    assert.equal(out.statusCode, 422);
    out = res();
    await fax.forFaxAvailableDidNumbers({ auth, body: { country_code: "GB", number_type: "local" } }, out);
    assert.equal(out.statusCode, 422);
    assert.equal(world.searches.length, 0);
    out = res();
    await fax.forFaxAvailableDidNumbers({ auth, body: { country_code: "US", number_type: "local" } }, out);
    assert.equal(out.statusCode, 200);
    assert.equal(world.searches.length, 1);
});

/* --- the request shape ----------------------------------------------------- */

test("the purchase accepts the new field and still refuses unknown ones", () => {
    const { buyFaxDidNumberValidation } = require(at("validators/FaxValidator.js"));
    const base = buyRequest().body;
    assert.equal(buyFaxDidNumberValidation.validate({ ...base, package_uuid: "11111111-1111-4111-8111-111111111111" }).error, undefined);
    assert.equal(buyFaxDidNumberValidation.validate({ ...base, package_uuid: "11111111-1111-4111-8111-111111111111", assign_to_user_uuid: "22222222-2222-4222-8222-222222222222" }).error, undefined);
    assert.equal(buyFaxDidNumberValidation.validate({ ...base, package_uuid: "11111111-1111-4111-8111-111111111111", assign_to_user_uuid: "" }).error, undefined);
    assert.match(buyFaxDidNumberValidation.validate({ ...base, package_uuid: "11111111-1111-4111-8111-111111111111", assign_to_user_uuid: "not-a-uuid" }).error.message, /valid UUID/);
    assert.ok(buyFaxDidNumberValidation.validate({ ...base, package_uuid: "11111111-1111-4111-8111-111111111111", amount: 1 }).error, "an invented field must still be refused");
});

/* --- which guard stands in front of which route ---------------------------- */

const loadRouter = (rel, extraStubs) => {
    /* Fresh copies, so each load sees the environment it was given. */
    for (const key of Object.keys(require.cache)) {
        if (key.startsWith(path.join(DIST, "routers")) || key.startsWith(path.join(DIST, "middlewares"))) delete require.cache[key];
    }
    const tag = (name) => Object.assign(() => {}, { tag: name });
    stub("middlewares/AuthMiddleware.js", asDefault(tag("auth")));
    stub("middlewares/PermissionGuard.js", {
        RequirePermission: (key, options) => tag(`perm:${key}${options && options.mode ? `:${options.mode}` : ""}`),
    });
    stub("middlewares/validator.js", { validate: () => tag("validate") });
    stub("middlewares/TelnyxWebhookAuth.js", asDefault(tag("signature")));
    stub("helpers/responseHelper.js", { catchErrors: () => tag("handler") });
    for (const [file, exports] of Object.entries(extraStubs || {})) stub(file, exports);
    const router = require(at(rel)).default;
    const routes = {};
    for (const layer of router.stack) {
        if (!layer.route) continue;
        for (const method of Object.keys(layer.route.methods)) {
            routes[`${method.toUpperCase()} ${layer.route.path}`] = layer.route.stack.map((s) => s.handle.tag || "inline");
        }
    }
    return routes;
};

test("buying is behind the buying permissions; using a line is behind sign-in and ownership", () => {
    delete process.env.FAX_PERMISSION_MODE;
    const routes = loadRouter("routers/faxRoute.js");
    const BUY = "perm:virtual_numbers.action.buy";
    const ASSIGN = "perm:virtual_numbers.action.assign_number";
    /* No role key here on purpose: the line is the licence, and the controller
       (tested above) and the SMS service refuse a line that is not the caller's. */
    assert.deepEqual(routes["POST /send"], ["auth", "handler"]);
    assert.deepEqual(routes["POST /list"], ["auth", "handler"]);
    assert.deepEqual(routes["POST /to-number-list"], ["auth", "handler"]);
    assert.deepEqual(routes["POST /did/number/assigned"], ["auth", "validate", "handler"]);
    assert.deepEqual(routes["POST /did/country/list"], ["auth", BUY, "validate", "handler"]);
    assert.deepEqual(routes["POST /available-did-numbers"], ["auth", BUY, "validate", "handler"]);
    assert.deepEqual(routes["POST /reserve-did-number"], ["auth", BUY, ASSIGN, "validate", "handler"]);
    /* With the fax licence patch on the tree the purchase is retired: the same
       guards stand in front of it, its validator is gone (it answers 409
       whatever it is sent), and four routes have joined - each decided, and
       tested, in ../../fax-licence/test/patched-dist.test.cjs. */
    assert.deepEqual(routes["POST /buy-did-numbers"], LICENSED ? ["auth", BUY, ASSIGN, "handler"] : ["auth", BUY, ASSIGN, "validate", "handler"]);
    /* The carrier has no session; its routes stay behind the signature check.
       With the third round on the tree what follows the check is that round's
       own wrapper ("inline": not one of the name tags), which answers the
       carrier that the event was taken and nothing else. */
    const WRAPPED = require("node:fs").existsSync(at("helpers/numbersRound3.js"));
    assert.deepEqual(routes["POST /webhook/inbound"], ["signature", WRAPPED ? "inline" : "handler"]);
    assert.deepEqual(routes["POST /webhook/failover"], ["signature", WRAPPED ? "inline" : "handler"]);
    if (LICENSED) {
        assert.deepEqual(routes["POST /licence"], ["auth", "handler"]);
        assert.deepEqual(routes["POST /usage"], ["auth", "handler"]);
        assert.deepEqual(routes["POST /assign-line"], ["auth", BUY, ASSIGN, "handler"]);
        assert.deepEqual(routes["POST /reassign-line"], ["auth", BUY, ASSIGN, "handler"]);
    }
    /* The third round (apply-numbers-round-3.sh) adds the fax history: a
       session, and the controller decides whose lines are shown - tested in
       ../../numbers-round-3/test/. */
    const ROUND3 = require("node:fs").existsSync(at("helpers/numbersRound3.js"));
    if (ROUND3) assert.deepEqual(routes["POST /ledger"], ["auth", "handler"]);
    assert.equal(Object.keys(routes).length, (LICENSED ? 14 : 10) + (ROUND3 ? 1 : 0), "a route was added without deciding who may call it");
});

test("FAX_PERMISSION_MODE=report turns the fax guards, and only those, into log lines", () => {
    process.env.FAX_PERMISSION_MODE = "report";
    try {
        const routes = loadRouter("routers/faxRoute.js");
        assert.deepEqual(routes["POST /buy-did-numbers"].slice(0, 3), ["auth", "perm:virtual_numbers.action.buy:report", "perm:virtual_numbers.action.assign_number:report"]);
    } finally {
        delete process.env.FAX_PERMISSION_MODE;
    }
});

test("the two older fax webhook addresses are behind the signature check", () => {
    /* Read, not loaded: this router pulls in most of the application's models. */
    const src = require("node:fs").readFileSync(at("routers/smsV1Route.js"), "utf8");
    assert.match(src, /const legacyFaxWebhookAuth = require\("\.\.\/middlewares\/TelnyxWebhookAuth"\)\.default;/);
    assert.match(src, /smsV1Route\.post\(`\/webhook\/fax`, legacyFaxWebhookAuth, /);
    assert.match(src, /smsV1Route\.post\(`\/webhook\/fax-failover`, legacyFaxWebhookAuth, /);
    assert.equal((src.match(/smsV1Route\.post\(`\/webhook\/fax[^`]*`, \(0, responseHelper_1\.catchErrors\)/g) || []).length, 0, "an unsigned fax webhook route is left");
});

/* --- the provisioning line -------------------------------------------------- */

test("the payment webhook provisions the number to the named person", () => {
    const src = require("node:fs").readFileSync(at("controllers/Stripe/PaymentController.js"), "utf8");
    assert.equal((src.match(/ownerOfPurchasedNumber\(metadata, resolvedUser\.uuid\)/g) || []).length, 1);
    const block = src.slice(src.indexOf("TelnyxService_1.TelnyxService.buyFaxDidNumber("), src.indexOf("createdDidRecords = [createdDid];"));
    assert.match(block, /user_uuid: require\("\.\.\/\.\.\/helpers\/faxPurchaseRules"\)\.ownerOfPurchasedNumber\(metadata, resolvedUser\.uuid\),/);
    assert.match(block, /created_by: resolvedUser\.uuid,/, "the buyer stays on record as who bought it");
});
