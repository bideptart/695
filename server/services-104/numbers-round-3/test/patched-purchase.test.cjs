/* What a call number is charged, and what its row keeps - on the patched
 * default-api files, loaded from a dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-purchase.test.cjs
 *
 * THIS MOVES REAL MONEY, so as little as possible here is a stand-in. Real, from
 * the tree under test:
 *
 *   controllers/DID/DidwwControllerOwn.createOrder     POST /api/didw/create-order (patched)
 *   helpers/CommonHelper                               its own proration sums, and addDidNumber (patched)
 *   helpers/stripeHelper                               how a payment is made, authorised and captured
 *   controllers/Stripe/PaymentController               the payment webhook's half: it reads the payment,
 *       .processManualCaptureDidPurchase               orders the number, writes the row and captures.
 *                                                      NOT patched - so "what the payment carries is what
 *                                                      the row keeps" is tested against the real other half
 *
 * Stand-ins: the payments provider's library (it records what it was asked to
 * authorise and capture), the tables (./world3.cjs), the package price row, and
 * the carrier (the numbers come off the shelf, so no carrier is called).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const W = require("./world3.cjs");
const { world, reset, res, at, catchErrors, stub, asDefault, numberRow, allLines, COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER } = W;

const moduleStub = (name, exports) => {
    const filename = require.resolve(name, { paths: [W.DIST] });
    const mod = new Module(filename);
    mod.filename = filename; mod.loaded = true; mod.exports = exports;
    require.cache[filename] = mod;
};

/* --- the payments provider ------------------------------------------------------- */
world.stripeLog = [];
class FakeStripe {
    constructor(key) {
        this.key = key;
        const find = (id) => world.intents.find((intent) => intent.id === id);
        this.paymentIntents = {
            create: async (payload) => {
                const intent = {
                    id: `pi_test_${world.intents.length + 1}`, client_secret: `pi_test_${world.intents.length + 1}_secret_x`,
                    status: payload.capture_method === "manual" ? "requires_capture" : "succeeded", amount: payload.amount, currency: payload.currency,
                    capture_method: payload.capture_method || "automatic", customer: payload.customer, payment_method: payload.payment_method, captured: 0,
                    metadata: Object.fromEntries(Object.entries(payload.metadata || {}).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)])),
                };
                world.intents.push(intent);
                return intent;
            },
            retrieve: async (id) => find(id),
            update: async (id, { metadata }) => { Object.assign(find(id).metadata, Object.fromEntries(Object.entries(metadata).map(([key, value]) => [key, String(value)]))); return find(id); },
            capture: async (id, options) => { const intent = find(id); intent.captured = options && options.amount_to_capture ? options.amount_to_capture : intent.amount; intent.status = "succeeded"; return intent; },
            cancel: async (id) => { const intent = find(id); intent.status = "canceled"; return intent; },
        };
        this.paymentMethods = { retrieve: async (id) => ({ id, customer: "cus_test", card: { last4: "4242", brand: "visa" } }) };
    }
}
moduleStub("stripe", Object.assign(FakeStripe, { default: FakeStripe, __esModule: true }));

/* --- the carrier ----------------------------------------------------------------- */
/* Numbers on our own shelf are claimed without a carrier call
   (DidwwControllerOwn.createOrderInternal). `world.shelf` is what is on it. */
stub("helpers/didInventory.js", {
    claimFromInventory: async (idOrNumber) => {
        const digits = String(idOrNumber).replace(/\D/g, "");
        return world.shelf.includes(digits) ? { did_number: digits, country_iso: "US", region_name: "New York", area_name: "New York" } : null;
    },
    returnToInventory: async (number) => { world.returned.push(number); },
});
/* The included-number claim does go to the carrier: an order, then the number it produced. */
moduleStub("axios", (() => {
    const http = {
        post: async (url, payload) => { world.carrierOrders.push([url, payload]); return { status: 201, data: { data: { id: "order-1", type: "orders", attributes: { status: "Completed", reference: "REF-1", items: [] } } } }; },
        get: async () => ({ status: 200, data: { data: [] } }),
        isAxiosError: () => false,
    };
    return Object.assign({}, http, { default: http });
})());
stub("helpers/didHelper.js", {
    WW_HEADER: {}, WW_HEADER2: {},
    findDID: async (id) => ({ id, sku: "sku-1", number: "12125550199" }),
    callDidwwGetRequest: async () => ({ data: [{ id: "carrier-did-1", attributes: { number: "12125550199" } }] }),
    addTrunkWholesale: async () => ({}), bindPurchasedDidToTrunk: async () => ({}),
});
stub("helpers/DidwwHelper.js", { callDidwwRequestWholeSaleApi: async () => ({ status: 500 }) });

/* --- what else the real files pull in and this purchase does not use ---------------- */
for (const rel of [
    "models/CustomRole.js", "models/QueueAgentModel.js", "models/QueueModel.js", "models/Role.js", "models/Site.js", "models/Admin/Organisation.js", "models/Country.js",
    "models/CompanyLicense.js", "models/DeviceSecurityModel.js", "models/RequestPlan.js", "models/PaymentDispute.js", "models/PaymentWebhook.js",
]) stub(rel, asDefault({ findOne: async () => null, findAll: async () => [], create: async (row) => row }));
for (const rel of ["services/CalendarApiService.js", "services/TenantApiService.js", "services/VideoApiService.js", "services/SocketApiService.js", "services/alerts/AlertService.js", "helpers/authHelper.js"]) stub(rel, {});
stub("utils/logger.js", { Logger: { info: () => {}, warn: () => {}, error: () => {} } });
moduleStub("geoip-lite", { lookup: () => null });
/* The package price row: did_countries_package_cost. The figures are this test's. */
const MONTHLY = 4.33;
stub("models/Admin/DidCountryModel.js", asDefault({
    findOne: async ({ where }) => (world.packages[where.uuid] || null),
    findAndCountAll: async () => ({ rows: [], count: 0 }),
}));

/* The REAL helpers, in place of the stand-ins ./world.cjs put there. */
for (const rel of ["helpers/CommonHelper.js", "helpers/stripeHelper.js", "controllers/DID/DidController.js"]) delete require.cache[require.resolve(at(rel))];
stub("controllers/DID/DidController.js", asDefault({}));
const CommonHelper = require(at("helpers/CommonHelper.js")).default;
CommonHelper.saveCard = async (...args) => { world.cardsSaved.push(args[1]); return { success: true, customer_id: "cus_test" }; };
CommonHelper.getClientIp = async () => "203.0.113.5";
CommonHelper.getStripeDetails = async () => ({ stripe_secret_key: "sk_test_standin" });
const Purchase = require(at("controllers/DID/DidwwControllerOwn.js")).default;
const purchase = new Purchase();
const PaymentController = require(at("controllers/Stripe/PaymentController.js")).default;
const payments = new PaymentController();

const A = "+12125550190";
const B = "+12125550191";
const C = "+12125550192";
const dateIn = (days) => { const day = new Date(Date.now() + days * 24 * 60 * 60 * 1000); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`; };
const start = (daysLeft = 15) => {
    reset();
    world.intents = []; world.shelf = [A, B, C].map((number) => number.slice(1)); world.returned = []; world.carrierOrders = []; world.cardsSaved = [];
    world.packages = { "pkg-us": { uuid: "pkg-us", country_code_iso2: "US", packages_cost: [{ type: "local", cost: MONTHLY }, { type: "tollfree", cost: 9.5 }] } };
    world.numbers = [];
    world.company.plan_duration = 1;
    world.company.plan_expiration_date = dateIn(daysLeft);
};
const order = async (body = {}) => {
    const out = res();
    const request = { auth: { company_uuid: COMPANY, uuid: ADMIN, email: "ada@example.com" }, body: Object.assign({ type: "stripe", did_ids: [A], country: "US", did_type: "local", name: "Front desk", package_uuid: "pkg-us", package_type: "local", payment_method_id: "pm_test_1", save: false }, body), headers: {} };
    await catchErrors(purchase.createOrder)(request, out);
    return out;
};
/* default-api's own sum for one number, for the days this company has left. */
const serverSum = async (monthly = MONTHLY) => {
    const period = await CommonHelper.calculateRemainingAndPlanDays(world.company.plan_expiration_date, world.company.plan_duration);
    return CommonHelper.calculateDeductCost(monthly, period.planDays, period.remainingDays, "DID");
};
/* The payment webhook's half, as the payments provider triggers it once the card is authorised. */
const fulfil = async (intent) => {
    let error = null;
    const lines = await allLines(async () => { try { await payments.processManualCaptureDidPurchase(intent, world.company, world.users[ADMIN]); } catch (caught) { error = caught; } });
    return { error, lines };
};

/* =============================================================================
 * The charge is the server's
 * ========================================================================== */

test("the amount authorised is the server's own sum - the package's monthly price for the days left - whatever is right in the request", async () => {
    start();
    const each = await serverSum();
    assert.ok(each > 2.1 && each < 2.2, `half a month of ${MONTHLY} is ${each}`);
    const out = await order({ amount: each });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.intents.length, 1);
    const intent = world.intents[0];
    assert.deepEqual([intent.amount, intent.capture_method, intent.status], [Math.round(each * 100), "manual", "requires_capture"]);
    /* what the payment carries: the charge as worked out here, and the monthly price */
    assert.deepEqual([intent.metadata.cost, intent.metadata.did_monthly_cost, intent.metadata.original_price, intent.metadata.did_ids], [String(each), String(MONTHLY), String(MONTHLY), A]);
    /* and the answer says what was authorised */
    assert.deepEqual([out.body.data.result.amount, out.body.data.result.monthly_price, out.body.data.result.numbers, out.body.data.result.payment_status], [each, MONTHLY, 1, "authorized"]);
});

test("a request that sends NO amount is charged the server's sum", async () => {
    start();
    const each = await serverSum();
    for (const none of [undefined, null, ""]) {
        world.intents = [];
        const out = await order({ amount: none });
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
        assert.equal(world.intents[0].amount, Math.round(each * 100));
    }
});

test("NEGATIVE CONTROL: an amount from the browser below the price is refused with the right amount, and nothing is authorised", async () => {
    start();
    const each = await serverSum();
    const out = await order({ amount: 0.5 });
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: `The amount due for this number is $${each.toFixed(2)}, not $0.50. Nothing was charged - please refresh the page and try again.` }]);
    assert.deepEqual(world.intents, [], "no payment was created");
    assert.deepEqual(world.cardsSaved, [], "and no card was saved for it");
    assert.deepEqual(world.did.created, []);
    /* above the price is refused too: the customer is not overcharged on the browser's say-so */
    const over = await order({ amount: each + 5 });
    assert.equal(over.statusCode, 422);
    assert.deepEqual(world.intents, []);
});

test("an amount within a cent of the server's is accepted - and the server's is still what is charged", async () => {
    start();
    const each = await serverSum();
    const out = await order({ amount: Number((each + 0.01).toFixed(2)) });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.intents[0].amount, Math.round(each * 100), "ours, not the browser's cent more");
    assert.equal(world.intents[0].metadata.cost, String(each));
});

test("three numbers cost three times one; a browser that sends the price of one is refused", async () => {
    start();
    const each = await serverSum();
    const total = Math.round(each * 100) * 3;
    const cheap = await order({ did_ids: [A, B, C], amount: each });
    assert.equal(cheap.statusCode, 422);
    assert.match(cheap.body.message, new RegExp(`^The amount due for these 3 numbers is \\$${(total / 100).toFixed(2).replace(".", "\\.")}, not `));
    assert.deepEqual(world.intents, []);
    const out = await order({ did_ids: [A, B, C], amount: total / 100 });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.intents[0].amount, total);
});

test("NEGATIVE CONTROL: a number whose price cannot be worked out is not sold, whatever amount is sent", async () => {
    start();
    /* the package has no price for that type */
    const noType = await order({ package_type: "mobile", amount: 0.5 });
    assert.deepEqual([noType.statusCode, noType.body.message], [422, "This number's price is not set, so it cannot be bought here."]);
    /* a price of nothing */
    world.packages["pkg-us"].packages_cost = [{ type: "local", cost: 0 }];
    assert.equal((await order({ amount: 0 })).statusCode, 422);
    /* a price that is not a number */
    world.packages["pkg-us"].packages_cost = [{ type: "local", cost: "ask us" }];
    assert.equal((await order({ amount: 1 })).statusCode, 422);
    /* no such package */
    assert.equal((await order({ package_uuid: "no-such-package", amount: 1 })).statusCode, 422);
    assert.deepEqual(world.intents, [], "no payment was created for any of them");
    assert.deepEqual(world.cardsSaved, []);
});

test("NEGATIVE CONTROL: no days left in the period - nothing can be charged, so nothing is sold", async () => {
    start(0);
    const out = await order({ amount: 0 });
    assert.deepEqual([out.statusCode, out.body.message], [422, "There are no days left in this billing period to charge a number for. Renew the plan, then buy the number."]);
    assert.deepEqual(world.intents, []);
});

test("the price is the package's, stored as text or as a list: both are read", async () => {
    start();
    world.packages["pkg-us"].packages_cost = JSON.stringify([{ type: "local", cost: "4.33" }]);
    const out = await order({});
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.intents[0].amount, Math.round((await serverSum()) * 100));
});

/* =============================================================================
 * What the number's row keeps: the monthly price
 * ========================================================================== */

test("the row keeps the package's MONTHLY price - through the real payment webhook - and the card is captured for what was authorised", async () => {
    start();
    const each = await serverSum();
    await order({ amount: each });
    const { error, lines } = await fulfil(world.intents[0]);
    assert.equal(error, null, lines.join("\n"));
    assert.equal(world.numbers.length, 1);
    const row = world.numbers[0];
    assert.deepEqual([row.did_number, row.company_uuid, Number(row.monthly_cost), row.type], [A, COMPANY, MONTHLY, "P"]);
    assert.notEqual(Number(row.monthly_cost), each, "not the prorated first charge");
    assert.deepEqual([world.intents[0].status, world.intents[0].captured], ["succeeded", Math.round(each * 100)]);
});

test("NEGATIVE CONTROL: three numbers bought together each keep ONE number's monthly price, not the whole order's first charge", async () => {
    start();
    const each = await serverSum();
    await order({ did_ids: [A, B, C] });
    const { error } = await fulfil(world.intents[0]);
    assert.equal(error, null);
    assert.deepEqual(world.numbers.map((row) => [row.did_number, Number(row.monthly_cost)]), [[A, MONTHLY], [B, MONTHLY], [C, MONTHLY]]);
    assert.equal(world.intents[0].captured, Math.round(each * 100) * 3);
});

test("a payment authorised BEFORE this patch still writes the monthly price: the payment already carried it", async () => {
    start();
    /* what the unpatched handler put on a payment: the browser's amount as `cost`, the package's price as `original_price`, no did_monthly_cost */
    const stripe = new FakeStripe("sk");
    const intent = await stripe.paymentIntents.create({ amount: 217, currency: "usd", capture_method: "manual", metadata: { triggered_by: "did_purchase", did_ids: A, company_uuid: COMPANY, user_uuid: ADMIN, cost: 2.17, original_price: MONTHLY, remaining_days: 15, did_country: "US", did_type: "L" } });
    const { error } = await fulfil(intent);
    assert.equal(error, null);
    assert.equal(Number(world.numbers[0].monthly_cost), MONTHLY);
});

test("an included number costs nothing a month, whatever the request says", async () => {
    start();
    world.shelf = [];
    world.users[COLLEAGUE].did_entitlement_total = 1;
    world.users[COLLEAGUE].did_entitlement_used = 0;
    const out = res();
    /* Called ON the controller. The router takes this method off the instance
       unbound, and it uses `this` - so POST /api/didw/claim-included answers
       "Cannot read properties of undefined" on the tree as it stands. That is
       not this round's to change; what IS this round's is the monthly cost the
       method states, which is what is tested here. */
    await catchErrors(purchase.claimIncludedNumber.bind(purchase))({ auth: { company_uuid: COMPANY, uuid: ADMIN }, body: { user_uuid: COLLEAGUE, available_did_id: "avail-1", country: "US", monthly_cost: 999, amount: 999 }, headers: {} }, out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.numbers.length, 1);
    assert.deepEqual([world.numbers[0].did_number, Number(world.numbers[0].monthly_cost), world.numbers[0].user_uuid, world.numbers[0].type], ["+12125550199", 0, COLLEAGUE, "F"]);
    assert.deepEqual(world.intents, [], "and nothing was charged");
});

/* =============================================================================
 * Every caller of the changed code
 * ========================================================================== */

test("the callers of addDidNumber are the three known ones, and each states the monthly cost it means", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const callers = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) {
                fs.readFileSync(full, "utf8").split("\n").forEach((line, index) => {
                    if (/CommonHelper(_1\.default)?\.addDidNumber\(/.test(line) && !/^\s*\/\//.test(line)) callers.push(`${path.relative(W.DIST, full)}:${index + 1}`);
                });
            }
        }
    };
    walk(W.DIST);
    const files = [...new Set(callers.map((caller) => caller.split(":")[0]))].sort();
    /* the payment webhook (monthly_cost from the payment), the included-number claim (stated 0 above), and
       createOrder2 - a handler no route reaches (asserted next) */
    assert.deepEqual(files, ["controllers/DID/DidwwControllerOwn.js", "controllers/Stripe/PaymentController.js"]);
    assert.equal(callers.length, 3, callers.join(", "));
    for (const router of ["routers/didRoute.js", "routers/didWRoute.js"]) assert.equal(/createOrder2/.test(fs.readFileSync(at(router), "utf8")), false, `${router} does not route to createOrder2`);
    assert.match(fs.readFileSync(at("controllers/Stripe/PaymentController.js"), "utf8"), /monthly_cost: Number\(\(_p = \(_o = metadata === null \|\| metadata === void 0 \? void 0 : metadata\.did_monthly_cost\) !== null && _o !== void 0 \? _o : metadata === null \|\| metadata === void 0 \? void 0 : metadata\.original_price\)/);
});

test("another company's package row and numbers play no part: the payment names the caller's company", async () => {
    start();
    world.numbers = [numberRow({ uuid: "theirs", did_number: A, company_uuid: OTHER_COMPANY })];
    const out = await order({});
    /* the duplicate check is the caller's own company's; the carrier and the table's own key decide the rest */
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.intents[0].metadata.company_uuid, COMPANY);
});

/* =============================================================================
 * release-forwarding's helper, and the two other callers that had the row in hand
 * ========================================================================== */

const HANDLING = JSON.stringify({ call_handling: { business_hours: { type: "EXTENSION", value: 2001 } } });
const quietly = async (work) => { let thrown = null; let result; await allLines(async () => { try { result = await work(); } catch (error) { thrown = error; } }); if (thrown) throw thrown; return result; };
const twoCompanies = () => {
    start();
    /* the same number, as the same text, on two accounts - the other company's row FIRST, which is the one a lookup by the number alone finds */
    world.numbers = [
        numberRow({ uuid: "theirs", did_number: A, company_uuid: OTHER_COMPANY, user_uuid: STRANGER, forward_call_actions: HANDLING }),
        numberRow({ uuid: "ours", did_number: A, company_uuid: COMPANY, user_uuid: ADMIN, forward_call_actions: HANDLING, deleted_at: null }),
    ];
    /* the stand-in table refuses two live rows of one number on an update, not on a test's own set-up */
};
const state = (uuid) => { const found = world.numbers.find((r) => r.uuid === uuid); return [found.deleted_at instanceof Date, found.user_uuid, found.forward_call_actions]; };

test("CommonHelper.releaseDidForwarding: handed a row, it acts on THAT row - by its id, on its company - not on whichever row holds the number", async () => {
    const DIDNumber = require(at("models/DIDNumber.js")).default;
    const real = DIDNumber.findOne;
    const asked = [];
    DIDNumber.findOne = async (options) => { asked.push(options.where); return real(options); };
    try {
        twoCompanies();
        assert.equal(await quietly(() => CommonHelper.releaseDidForwarding("mcm_test", A, { uuid: "ours", company_uuid: COMPANY })), true);
        assert.deepEqual(asked, [{ uuid: "ours", company_uuid: COMPANY }], "found by its id, on its company - not by the number");
        assert.deepEqual(state("ours"), [true, null, null], "ours is taken off its account");
        assert.deepEqual(state("theirs"), [false, STRANGER, HANDLING], "the other company's row of the same number is untouched");
        /* NEGATIVE CONTROL: the right id with the wrong company, or half a row, finds nothing and changes nothing */
        for (const owned of [{ uuid: "theirs", company_uuid: COMPANY }, { uuid: "theirs" }, { company_uuid: OTHER_COMPANY }, {}]) {
            await assert.rejects(quietly(() => CommonHelper.releaseDidForwarding("mcm_test", A, owned)), /DID number not found/, JSON.stringify(owned));
            assert.deepEqual(state("theirs"), [false, STRANGER, HANDLING], JSON.stringify(owned));
        }
        /* and what it did before - a caller that names no row has the number found by itself, whoever's it is */
        asked.length = 0;
        assert.equal(await quietly(() => CommonHelper.releaseDidForwarding("mcm_test", A)), true);
        assert.deepEqual(asked, [{ did_number: A }]);
        assert.deepEqual(state("theirs"), [true, null, null], "which is why no caller is left that names no row");
    } finally {
        DIDNumber.findOne = real;
    }
});

test("NEGATIVE CONTROL: every caller of releaseDidForwarding hands it the row - none is left that finds a number by the number alone", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const calls = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) {
                fs.readFileSync(full, "utf8").split("\n").forEach((line) => {
                    if (/CommonHelper(_1\.default)?\.releaseDidForwarding\(/.test(line) && !/^\s*\/\//.test(line)) calls.push([path.relative(W.DIST, full), line.trim()]);
                });
            }
        }
    };
    walk(W.DIST);
    assert.deepEqual(calls.map((found) => found[0]).sort(), ["controllers/CronController.js", "controllers/DID/DidController.js", "controllers/Stripe/PaymentController.js"]);
    for (const [file, line] of calls) assert.match(line, /releaseDidForwarding\([^;]*, \{ uuid: [^;]*, company_uuid: [^;]* \}\);$/, `${file}: ${line}`);
});

test("NEGATIVE CONTROL a lost dispute: the number that payment bought, released since and sold on to another company, is NOT taken from the company that has it now", async () => {
    twoCompanies();
    /* ours was released long ago; the other company bought the number afterwards and has it live */
    world.numbers.find((r) => r.uuid === "ours").deleted_at = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const lines = await allLines(() => payments.releaseDidServiceForLostDispute({
        dispute: { id: "dp_test_1", status: "lost" }, transitionedToLost: true,
        company: { uuid: COMPANY, db_name: "mcm_test" },
        billing: { type: "DID Purchase", company_uuid: COMPANY, did_uuid: "ours", charge_token: "pi_test_dispute" },
    }));
    assert.deepEqual(state("theirs"), [false, STRANGER, HANDLING], "the company that has the number now keeps it, routed and assigned");
    assert.equal(lines.filter((line) => /Failed to release DID service for lost dispute dp_test_1/.test(line)).length, 1, "and the row that could not be found is said, once");
});

test("a lost dispute: the company's own live number is taken out of service, as before", async () => {
    start();
    world.numbers = [numberRow({ uuid: "ours", did_number: A, company_uuid: COMPANY, user_uuid: ADMIN, forward_call_actions: HANDLING })];
    await allLines(() => payments.releaseDidServiceForLostDispute({
        dispute: { id: "dp_test_2", status: "lost" }, transitionedToLost: true,
        company: { uuid: COMPANY, db_name: "mcm_test" },
        billing: { type: "DID Purchase", company_uuid: COMPANY, did_uuid: "ours", charge_token: "pi_test_dispute" },
    }));
    assert.deepEqual(state("ours"), [true, null, null]);
});
