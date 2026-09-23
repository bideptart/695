#!/usr/bin/env node
/* Behaviour tests for the card block, run against a PATCHED COPY of the live
 * default-api dist. Loads the real patched routers, stripeHelper, CommonHelper,
 * CronController and CardBlockGuard; stubs every npm package (Stripe included,
 * so nothing leaves the machine) and every other internal module.
 *
 *   node test/card-block.test.cjs <patched-dist>
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const assert = require("assert");

const DIST = path.resolve(process.argv[2] || "");
if (!fs.existsSync(path.join(DIST, "middlewares", "CardBlockGuard.js"))) {
    console.error("usage: node card-block.test.cjs <patched-dist>  (CardBlockGuard.js not found)");
    process.exit(2);
}

const BLOCKED = "11111111-1111-4111-8111-111111111111";
const PAID = "22222222-2222-4222-8222-222222222222";
const TRIAL = "33333333-3333-4333-8333-333333333333";
const TRIAL_BLOCKED = "44444444-4444-4444-8444-444444444444";
const TRIAL_FLAG = { [TRIAL]: "Y", [TRIAL_BLOCKED]: "Y", [BLOCKED]: "N", [PAID]: "N" };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "card-block-test-"));
const LIST = path.join(tmp, "card-blocked-companies.json");
fs.writeFileSync(LIST, JSON.stringify({ company_uuids: [BLOCKED.toUpperCase(), TRIAL_BLOCKED] }));
process.env.CARD_BLOCK_LIST_FILE = LIST;
process.env.CARD_BLOCK_RECHECK_MS = "0";

/* ---------------- stub loader ---------------- */
const stripeCalls = [];
const permissive = () => {
    const target = function () { };
    const proxy = new Proxy(target, {
        get(_t, key) {
            if (key === "then") return undefined;
            if (key === "__esModule") return true;
            if (key === Symbol.toPrimitive) return () => "";
            return proxy;
        },
        apply(_t, _this, args) {
            if (args.length === 3 && typeof args[2] === "function") { args[2](); }
            return proxy;
        },
        construct() { return proxy; },
    });
    return proxy;
};

class StripeStub {
    constructor(key) {
        stripeCalls.push(["new", key]);
        const rec = (name, result) => (...args) => { stripeCalls.push([name, ...args]); return Promise.resolve(result(...args)); };
        this.paymentMethods = {
            attach: rec("paymentMethods.attach", (id) => ({ id })),
            retrieve: rec("paymentMethods.retrieve", (id) => ({ id, customer: "cus_test", type: "card", card: { last4: "4242", brand: "visa", exp_month: 1, exp_year: 2030 } })),
        };
        this.paymentIntents = { create: rec("paymentIntents.create", () => ({ id: "pi_test", status: "succeeded" })) };
        this.customers = {
            create: rec("customers.create", () => ({ id: "cus_new" })),
            update: rec("customers.update", () => ({})),
            retrieve: rec("customers.retrieve", () => ({ id: "cus_test" })),
        };
    }
}
const stripeExport = Object.assign(StripeStub, { default: StripeStub, __esModule: true });

const reached = [];
const controllerStub = () => {
    const methods = () => new Proxy({}, { get: (_t, name) => function (req, res) { reached.push(String(name)); res.status(200).json({ success: true, reached: String(name) }); } });
    const ctor = function () { return methods(); };
    ctor.prototype = methods();
    return { __esModule: true, default: ctor };
};

let stubs = {};
let real = new Set();
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
    let resolved = null;
    if (request.startsWith(".") || request.startsWith("/")) {
        resolved = path.resolve(path.dirname(parent.filename), request);
        if (!resolved.endsWith(".js")) resolved += ".js";
    }
    const key = resolved ? path.relative(DIST, resolved).replace(/\.js$/, "") : request;
    if (Object.prototype.hasOwnProperty.call(stubs, key)) return stubs[key];
    if (resolved && real.has(key)) return origLoad.call(this, resolved, parent, isMain);
    if (key.startsWith("controllers/")) return controllerStub();
    if (!resolved && ["fs", "path", "crypto", "http", "https", "os", "util", "events", "url", "stream", "zlib", "child_process"].includes(request)) {
        return origLoad.call(this, request, parent, isMain);
    }
    return permissive();
};
const freshRequire = (rel) => {
    for (const k of Object.keys(require.cache)) if (k.startsWith(DIST)) delete require.cache[k];
    return require(path.join(DIST, rel));
};

/* ---------------- tiny express ---------------- */
const makeRouterStub = (registry) => ({
    __esModule: true,
    default: Object.assign(() => { }, {
        Router: () => {
            const r = {};
            for (const m of ["get", "post", "put", "patch", "delete", "use", "all"]) {
                r[m] = (p, ...handlers) => { registry.push({ method: m, path: p, handlers }); return r; };
            }
            return r;
        },
    }),
});
const makeRes = () => {
    const res = { statusCode: 200, body: undefined, ended: false };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; res.ended = true; return res; };
    res.send = res.json;
    return res;
};
const runChain = async (handlers, req) => {
    const res = makeRes();
    for (const h of handlers) {
        if (res.ended) break;
        let calledNext = false;
        await h(req, res, (err) => { if (err) throw err; calledNext = true; });
        if (!calledNext && !res.ended) break;
    }
    return res;
};

const results = [];
const test = async (name, fn) => {
    try { await fn(); results.push(["PASS", name]); }
    catch (e) { results.push(["FAIL", name + "\n        " + (e && e.message)]); }
};

const guard = () => require(path.join(DIST, "middlewares", "CardBlockGuard.js"));
const MESSAGE_TEXT = "Card payments are disabled for this account. Contact support.";

(async () => {
    /* ---------------- 1. routes ---------------- */
    const ROUTER_STUBS = () => ({
        "middlewares/AuthMiddleware": { __esModule: true, default: (req, _res, next) => { req.auth = req._auth || null; next(); } },
        "helpers/responseHelper": { catchErrors: (fn) => fn },
        "models/Company": { __esModule: true, default: { findOne: async ({ where }) => ({ is_trial: TRIAL_FLAG[where.uuid] || "N" }) } },
        stripe: stripeExport,
    });
    const ROUTES = [
        // [router file, path, always?]
        ["routers/cardRoute.js", "/add", true],
        ["routers/cardRoute.js", "/set-default", true],
        ["routers/paymentRoute.js", "/plan-renew", true],
        ["routers/paymentRoute.js", "/charge", true],
        ["routers/paymentRoute.js", "/add-fundV2", true],
        ["routers/paymentRoute.js", "/upgrade-trial-plan", true],
        ["routers/didRoute.js", "/create-order", false],
        ["routers/didWRoute.js", "/order", false],
        ["routers/didWRoute.js", "/create-order", false],
        ["routers/faxRoute.js", "/buy-did-numbers", false],
        ["routers/planRoute.js", "/buy-extra-storage", false],
        ["routers/userRoute.js", "/add-member", false],
        ["routers/userRoute.js", "/buy-license", false],
        ["routers/companyAddonRoute.js", "/buy", false],
        ["routers/authRoute.js", "/purchase-did", false],
    ];
    const MESSAGE = "Card payments are disabled for this account. Contact support.";
    const cardBody = { payment_method_id: "pm_card_visa", amount: 5 };

    for (const [file, routePath, always] of ROUTES) {
        const registry = [];
        stubs = Object.assign(ROUTER_STUBS(), { express: makeRouterStub(registry) });
        real = new Set([file.replace(/\.js$/, ""), "middlewares/CardBlockGuard"]);
        freshRequire(file);
        const route = registry.find((r) => r.method === "post" && r.path === routePath);
        const label = `${file} POST ${routePath}`;
        await test(`${label}: route registered with the guard after auth`, async () => {
            assert(route, "route not registered");
            const g = guard();
            const at = route.handlers.findIndex((h) => h === g.cardBlockAlways || h === g.cardBlockWhenCardInBody);
            assert(at > 0, "guard not in the chain after the first handler");
            assert.strictEqual(route.handlers[at], always ? g.cardBlockAlways : g.cardBlockWhenCardInBody);
        });
        if (!route) continue;
        await test(`${label}: blocked company with a card -> 403, controller not reached, no Stripe call`, async () => {
            reached.length = 0; stripeCalls.length = 0;
            const res = await runChain(route.handlers, { method: "POST", originalUrl: routePath, _auth: { company_uuid: BLOCKED }, body: { ...cardBody }, params: {} });
            assert.strictEqual(res.statusCode, 403);
            assert.deepStrictEqual(res.body, { success: false, message: MESSAGE });
            assert.strictEqual(reached.length, 0, "controller was reached");
            assert.strictEqual(stripeCalls.length, 0, "Stripe was called");
        });
        await test(`${label}: non-listed paid company -> reaches controller unchanged`, async () => {
            reached.length = 0;
            const res = await runChain(route.handlers, { method: "POST", originalUrl: routePath, _auth: { company_uuid: PAID }, body: { ...cardBody }, params: {} });
            assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
            assert.strictEqual(reached.length, 1);
        });
        if (!always) {
            await test(`${label}: blocked company WITHOUT card data -> still allowed (no card involved)`, async () => {
                reached.length = 0;
                const res = await runChain(route.handlers, { method: "POST", originalUrl: routePath, _auth: { company_uuid: BLOCKED }, body: { users: [{ email: "a@b.c" }] }, params: {} });
                assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
                assert.strictEqual(reached.length, 1);
            });
            await test(`${label}: blocked company with card nested in body.payment -> 403`, async () => {
                const res = await runChain(route.handlers, { method: "POST", originalUrl: routePath, _auth: { company_uuid: BLOCKED }, body: { payment: { type: "saved-card", card_id: "c1" } }, params: {} });
                assert.strictEqual(res.statusCode, 403);
            });
        }
        if (file === "routers/cardRoute.js" && routePath === "/add") {
            await test(`${label}: trial company (not listed) -> existing trial block, message unchanged`, async () => {
                reached.length = 0;
                const res = await runChain(route.handlers, { method: "POST", originalUrl: routePath, _auth: { company_uuid: TRIAL }, body: { ...cardBody }, params: {} });
                assert.strictEqual(res.statusCode, 403);
                assert.deepStrictEqual(res.body, { success: false, message: "Free trial accounts cannot add a card." });
                assert.strictEqual(reached.length, 0);
            });
            await test(`${label}: trial AND listed -> trial block answers first (unchanged)`, async () => {
                const res = await runChain(route.handlers, { method: "POST", originalUrl: routePath, _auth: { company_uuid: TRIAL_BLOCKED }, body: { ...cardBody }, params: {} });
                assert.strictEqual(res.statusCode, 403);
                assert.strictEqual(res.body.message, "Free trial accounts cannot add a card.");
            });
        }
    }

    // initial-plan-payment has no login: the company comes from the body.
    {
        const registry = [];
        stubs = Object.assign(ROUTER_STUBS(), { express: makeRouterStub(registry) });
        real = new Set(["routers/paymentRoute", "middlewares/CardBlockGuard"]);
        freshRequire("routers/paymentRoute.js");
        const route = registry.find((r) => r.path === "/initial-plan-payment");
        await test("routers/paymentRoute.js POST /initial-plan-payment (no login): blocked company_uuid in body -> 403", async () => {
            reached.length = 0;
            const res = await runChain(route.handlers, { method: "POST", originalUrl: "/initial-plan-payment", body: { company_uuid: BLOCKED, payment: { payment_method_id: "pm_x" } }, params: {} });
            assert.strictEqual(res.statusCode, 403);
            assert.strictEqual(reached.length, 0);
        });
        await test("routers/paymentRoute.js POST /initial-plan-payment (no login): other company -> unchanged", async () => {
            reached.length = 0;
            const res = await runChain(route.handlers, { method: "POST", originalUrl: "/initial-plan-payment", body: { company_uuid: PAID, payment: { payment_method_id: "pm_x" } }, params: {} });
            assert.strictEqual(res.statusCode, 200);
            assert.strictEqual(reached.length, 1);
        });
    }

    /* ---------------- 2. stripeHelper ---------------- */
    stubs = {
        stripe: stripeExport,
        "helpers/CommonHelper": { __esModule: true, default: { getStripeDetails: async () => ({ stripe_secret_key: "sk_test_stub" }) } },
        dotenv: { config: () => ({}) },
    };
    real = new Set(["helpers/stripeHelper", "middlewares/CardBlockGuard"]);
    const sh = freshRequire("helpers/stripeHelper.js");
    await test("stripeHelper.createPaymentIntent: blocked company -> refused, no Stripe call", async () => {
        stripeCalls.length = 0;
        const r = await sh.createPaymentIntent(1000, "usd", "cus_x", "pm_x", { company_uuid: BLOCKED }, BLOCKED, true);
        assert.deepStrictEqual(r, { success: false, message: MESSAGE_TEXT });
        assert.strictEqual(stripeCalls.length, 0);
    });
    await test("stripeHelper.createPaymentIntent: other company -> Stripe paymentIntents.create called once", async () => {
        stripeCalls.length = 0;
        const r = await sh.createPaymentIntent(1000, "usd", "cus_x", "pm_x", { company_uuid: PAID }, PAID, true);
        assert.strictEqual(r.success, true, JSON.stringify(r));
        assert.strictEqual(stripeCalls.filter((c) => c[0] === "paymentIntents.create").length, 1);
    });
    await test("stripeHelper.saveCard: blocked company -> refused, no attach", async () => {
        stripeCalls.length = 0;
        const r = await sh.saveCard("cus_x", "pm_x", true, BLOCKED);
        assert.strictEqual(r.success, false);
        assert.strictEqual(r.message, MESSAGE_TEXT);
        assert.strictEqual(stripeCalls.length, 0);
    });
    await test("stripeHelper.saveCard: other company -> attach called", async () => {
        stripeCalls.length = 0;
        const r = await sh.saveCard("cus_x", "pm_x", true, PAID);
        assert.strictEqual(r.success, true, JSON.stringify(r));
        assert.strictEqual(stripeCalls.filter((c) => c[0] === "paymentMethods.attach").length, 1);
    });

    /* ---------------- 3. CommonHelper.saveCard ---------------- */
    stubs = { stripe: stripeExport };
    real = new Set(["helpers/CommonHelper", "middlewares/CardBlockGuard"]);
    const CH = freshRequire("helpers/CommonHelper.js").default;
    const SENTINEL = new Error("reached getStripeDetails");
    CH.getStripeDetails = async () => { throw SENTINEL; };
    await test("CommonHelper.saveCard: blocked company (userData) -> refused before Stripe", async () => {
        stripeCalls.length = 0;
        const r = await CH.saveCard({ company_uuid: BLOCKED }, "pm_x", true);
        assert.strictEqual(r.success, false);
        assert.strictEqual(r.message, MESSAGE_TEXT);
        assert.strictEqual(stripeCalls.length, 0);
    });
    await test("CommonHelper.saveCard: blocked company passed as req (FaxController shape) -> refused", async () => {
        const r = await CH.saveCard({ auth: { company_uuid: BLOCKED } }, "pm_x", true);
        assert.strictEqual(r.message, MESSAGE_TEXT);
    });
    await test("CommonHelper.saveCard: other company -> continues to getStripeDetails (unchanged path)", async () => {
        await assert.rejects(() => CH.saveCard({ company_uuid: PAID }, "pm_x", true), (e) => e === SENTINEL);
    });

    /* ---------------- 4. renewPlanCron + auto-recharge ---------------- */
    const billing = [];
    const intents = [];
    const cronStubs = (companyUuid) => ({
        stripe: stripeExport,
        sequelize: { Op: new Proxy({}, { get: (_t, k) => String(k) }), literal: () => "lit", fn: () => "fn", col: () => "col", Sequelize: { literal: () => "lit" } },
        moment: { __esModule: true, default: () => ({ format: () => "2026-10-23" }) },
        utils: { formatDate: () => "2026-10-23", addDays: () => new Date() },
        "models/Company": { __esModule: true, default: {
            findAll: async () => [{ uuid: companyUuid, plan_uuid: "plan-1", licenses: 1, plan_duration: 1, stripe_token: "cus_test", amount: 0, DiffDate: 0 }],
            findOne: async () => ({ uuid: companyUuid, is_trial: "N", licenses: 1, plan_duration: 1, address: {}, purchase_plan_detail: null }),
            update: async () => [0],
        } },
        "models/CompanyLicense": { __esModule: true, default: { count: async () => 0 } },
        "models/RequestPlan": { __esModule: true, default: { findOne: async () => null } },
        "models/Plan": { __esModule: true, default: { findOne: async () => ({ uuid: "plan-1" }) } },
        "models/Card": { __esModule: true, default: { findOne: async () => ({ payment_method_id: "pm_saved", user_uuid: "u1" }) } },
        "models/Billing": { __esModule: true, default: { create: async (row) => { billing.push(row); return row; } } },
        "models/User": { __esModule: true, default: {
            update: async () => [0],
            findAll: async () => [{ uuid: "u1", company_uuid: companyUuid, company: { uuid: companyUuid, amount: 1, stripe_token: "cus_test" }, auto_recharge_setting: { enabled: true, threshold_amount: 5, refill_amount: 10 } }],
        } },
        "helpers/CommonHelper": { __esModule: true, default: {
            generateUniqueTimeString: async () => "bill-1",
            planPricing: async () => ({ original_price: 10 }),
            calculatePlanTax: async () => ({ total_cost: 10 }),
            getStripeDetails: async () => ({ stripe_secret_key: "sk_test_stub" }),
            getPlanAiFreeMinutes: () => ({}),
        } },
        "helpers/stripeHelper": { createPaymentIntent: async (...args) => { intents.push(args); return { success: true, data: { status: "succeeded" } }; } },
        "helpers/AddonRenewal": { chargeHeldAddons: async () => ({}) },
        "controllers/BaseController": { __esModule: true, default: class BaseController { } },
    });
    const runCron = async (companyUuid, method) => {
        billing.length = 0; intents.length = 0; stripeCalls.length = 0;
        stubs = cronStubs(companyUuid);
        real = new Set(["controllers/CronController", "middlewares/CardBlockGuard"]);
        const CC = freshRequire("controllers/CronController.js").default;
        CC.isAutoRechargeLowBalanceRunning = false;
        const cron = new CC();
        const log = console.log; console.log = () => { };
        try { await cron[method](); } finally { console.log = log; }
    };
    await test("renewPlanCron: blocked company WITH a primary card row -> no charge attempted; failed Billing row as for no card", async () => {
        await runCron(BLOCKED, "renewPlanCron");
        assert.strictEqual(intents.length, 0, "createPaymentIntent called");
        assert.strictEqual(stripeCalls.filter((c) => c[0] !== "new").length, 0, "Stripe touched");
        assert.strictEqual(billing.length, 1);
        assert.strictEqual(billing[0].status, "Failed");
    });
    await test("renewPlanCron: other company with a card -> charge attempted once (unchanged)", async () => {
        await runCron(PAID, "renewPlanCron");
        assert.strictEqual(intents.length, 1);
        assert.strictEqual(intents[0][4].company_uuid, PAID);
    });
    await test("autoRechargeLowBalanceHandler: blocked company -> no Stripe charge", async () => {
        await runCron(BLOCKED, "autoRechargeLowBalanceHandler");
        assert.strictEqual(stripeCalls.filter((c) => c[0] === "paymentIntents.create").length, 0);
    });
    await test("autoRechargeLowBalanceHandler: other company -> Stripe charge attempted (unchanged)", async () => {
        await runCron(PAID, "autoRechargeLowBalanceHandler");
        assert.strictEqual(stripeCalls.filter((c) => c[0] === "paymentIntents.create").length, 1);
    });

    /* ---------------- 5. webhook (static: the handler is too large to drive) ---------------- */
    await test("PaymentController webhook: both card-saving branches carry the block (static check)", async () => {
        const src = fs.readFileSync(path.join(DIST, "controllers/Stripe/PaymentController.js"), "utf8");
        assert.strictEqual((src.match(/isSavedForFutureUse && [^\n]*CardBlockGuard_1\.isCardBlocked/g) || []).length, 2);
        assert.strictEqual((src.match(/if \(isSavedForFutureUse && /g) || []).length, 2);
    });

    /* ---------------- 6. the list file ---------------- */
    const g = guard();
    await test("list: UUIDs match case-insensitively", async () => {
        assert.strictEqual(g.isCardBlocked(BLOCKED.toUpperCase()), true);
        assert.strictEqual(g.isCardBlocked(PAID), false);
        assert.strictEqual(g.isCardBlocked(""), false);
        assert.strictEqual(g.isCardBlocked(undefined), false);
    });
    await test("list: a malformed file keeps the last good list", async () => {
        const err = console.error; console.error = () => { };
        fs.writeFileSync(LIST, "{ not json");
        fs.utimesSync(LIST, new Date(), new Date(Date.now() + 5000));
        try { assert.strictEqual(g.isCardBlocked(BLOCKED), true); } finally { console.error = err; }
    });
    await test("list: an edited file is picked up without a restart; [] lifts the block", async () => {
        const log = console.log; console.log = () => { };
        fs.writeFileSync(LIST, "[]");
        fs.utimesSync(LIST, new Date(), new Date(Date.now() + 10000));
        try { assert.strictEqual(g.isCardBlocked(BLOCKED), false); } finally { console.log = log; }
        fs.writeFileSync(LIST, JSON.stringify([PAID]));
        fs.utimesSync(LIST, new Date(), new Date(Date.now() + 15000));
        console.log = () => { };
        try { assert.strictEqual(g.isCardBlocked(PAID), true); } finally { console.log = log; }
    });

    Module._load = origLoad;
    fs.rmSync(tmp, { recursive: true, force: true });
    let failed = 0;
    for (const [state, name] of results) { if (state === "FAIL") failed++; console.log(`${state}  ${name}`); }
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
