/* Who may reach what the back office API adds - on the patched default-api
 * files, loaded from a dist/ tree:
 *
 *   BACK_OFFICE_DIST=/path/to/dist node --test test/patched-routes.test.cjs
 *
 * Real, from the tree under test: routers/Admin/index.js (read as text),
 * routers/Admin/faxLinesRoute, companyOverviewRoute, plansRoute, addonRoute,
 * didRoute, middlewares/AdminMiddleware, controllers/Admin/BackOfficeController
 * and the two helpers - driven over HTTP on this machine, through express
 * itself, so that a refusal is the refusal a browser would get.
 *
 * Stand-ins (./world.cjs): the tables, the SMS service, the carrier, and the
 * one administrator there is.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const W = require("./world.cjs");
const { world, reset, at, stub, asDefault, withEnv, allLines, STAFF, COMPANY, ADMIN, COLLEAGUE } = W;

const express = require(require.resolve("express", { paths: [W.DIST] }));
const jwt = require(require.resolve("jsonwebtoken", { paths: [W.DIST] }));
const SECRET = "made-up-signing-secret-for-this-test";

/* The real guard, and the real routers. The three older routers are loaded
   with their own controllers - whose list handlers are the patched ones. */
stub("helpers/DidStockLifecycle.js", { list: async () => ({ rows: [], count: 0, states: {}, page: 1, limit: 50 }), levels: async () => [] });
for (const rel of ["services/SummaryLogsService.js", "services/DidwwService.js"]) { try { stub(rel, {}); } catch (missing) { /* not every tree has it */ } }
const guard = require(at("middlewares/AdminMiddleware.js")).default;
const faxLinesRoute = require(at("routers/Admin/faxLinesRoute.js")).default;
const companyOverviewRoute = require(at("routers/Admin/companyOverviewRoute.js")).default;
const plansRoute = require(at("routers/Admin/plansRoute.js")).default;
const addonRoute = require(at("routers/Admin/addonRoute.js")).default;
const didRoute = require(at("routers/Admin/didRoute.js")).default;
const { BackOfficeController } = require(at("controllers/Admin/BackOfficeController.js"));
const INDEX = fs.readFileSync(at("routers/Admin/index.js"), "utf8");

/* --- an express application, mounted the way routers/Admin/index.js mounts ----------------- */
const app = express();
app.use(express.json());
const admin = express.Router();
admin.use("/plan", guard, plansRoute);
admin.use("/addon", guard, addonRoute);
admin.use("/company-ops", guard, companyOverviewRoute);
admin.use("/fax", guard, faxLinesRoute);
admin.use("/did", guard, didRoute);
app.use("/api/admin", admin);
/* NOT how they are mounted: the two new routers with nothing in front of
   them, to see what each route carries by itself. */
app.use("/no-mount-guard/company-ops", companyOverviewRoute);
app.use("/no-mount-guard/fax", faxLinesRoute);
/* NOT in the patch at all: the same three handlers with no guard anywhere -
   the control that shows what the guard is stopping. */
{
    const bare = express.Router();
    const handlers = new BackOfficeController();
    bare.post("/company-ops/overview", W.catchErrors((req, res) => handlers.overview(req, res)));
    bare.post("/fax/lines", W.catchErrors((req, res) => handlers.faxLines(req, res)));
    bare.post("/fax/lines/carrier", W.catchErrors((req, res) => handlers.faxLineCarrier(req, res)));
    app.use("/no-guard-at-all", bare);
}

let server;
let origin;
test.before(async () => {
    await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise((resolve) => server.close(resolve)); });

const ask = async (method, route, { token, body } = {}) => {
    const answer = await fetch(`${origin}${route}`, {
        method,
        headers: Object.assign({ "Content-Type": "application/json" }, token === undefined ? {} : { Authorization: token }),
        body: method === "GET" ? undefined : JSON.stringify(body === undefined ? {} : body),
    });
    return { status: answer.status, body: await answer.json().catch(() => null) };
};
const session = (claims, secret = SECRET) => `Bearer ${jwt.sign(claims, secret)}`;
const run = (work) => withEnv({ JWT_SECRET: SECRET }, work);

const start = () => {
    reset();
    world.numbers = [W.numberRow({ uuid: "did-1", did_number: W.FAX_LINE, is_fax_enabled: true, user_uuid: ADMIN, did_id: "3061122464919586658", created_at: "2026-10-01T14:10:57Z" })];
    world.telnyx.held = [{ id: "3061122464919586658", phone_number: W.FAX_LINE, status: "active", connection_id: "conn-1" }];
};
/* What the handlers would have touched had a request reached them. */
const touched = () => ({ statements: world.bo.statements.length, sms: world.sms.calls.length, carrier: world.telnyx.lookups.length, plans: world.planQueries.length, reads: world.bo.modelReads.length });
const UNTOUCHED = { statements: 0, sms: 0, carrier: 0, plans: 0, reads: 0 };

const NEW_ROUTES = [
    ["POST", "/company-ops/overview", { company_uuid: COMPANY }],
    ["POST", "/fax/lines", {}],
    ["POST", "/fax/lines/carrier", { uuid: "did-1" }],
];
const EXTENDED_ROUTES = [
    ["POST", "/plan/list", {}],
    ["POST", "/addon/list", {}],
    ["GET", "/did/inventory/list", undefined],
];

/* Everybody who is not the provider's administrator. */
const NOT_STAFF = () => [
    ["no session", undefined],
    ["a bare word", "Bearer"],
    ["something that is not a token", "Bearer not-a-token"],
    /* a tenant's session: signed by this very server, for a person who is not staff - the account owner included */
    ["a tenant's session (the account owner)", session({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN" })],
    ["a tenant's session (a colleague)", session({ uuid: COLLEAGUE, company_uuid: COMPANY, role: "AGENT" })],
    ["the sign-up's token", session({ uuid: COLLEAGUE, company_uuid: COMPANY, purpose: "signup" })],
    /* a token that names a member of staff but was not signed by this server */
    ["an administrator's id signed by somebody else", session({ uuid: STAFF }, "another-secret")],
    ["a session with no id in it", session({ company_uuid: COMPANY })],
];

/* =============================================================================
 * Where the routes are, and what stands in front of them
 * ========================================================================== */

test("the back-office index mounts the two new routers behind the administrator's guard - and the list of mounts with no guard is the six it was", () => {
    assert.equal(INDEX.includes('adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOverviewRoute_1.default);\n'), true);
    assert.equal(INDEX.includes('adminRoute.use("/fax", AdminMiddleware_1.default, faxLinesRoute_1.default);\n'), true);
    /* the overview's router comes AFTER the company-ops router that was there: it takes only what that one does not have */
    assert.equal(INDEX.indexOf("companyOpsRoute_1.default);") < INDEX.indexOf("companyOverviewRoute_1.default);"), true);
    /* the same reading of the index the third round's own test pins (numbers-round-3/test/patched-routes.test.cjs, Z2) */
    const mounts = [...INDEX.matchAll(/adminRoute\.use\("([^"]+)", (AdminMiddleware_1\.default, )?\w+\.default\);/g)].map((found) => [found[1], Boolean(found[2])]);
    assert.deepEqual(mounts.filter(([, guarded]) => !guarded).map(([mount]) => mount), ["/company", "/campaign", "/organisation", "/ai", "/alerts", "/otp"], "these six, and no seventh");
    assert.deepEqual(mounts.filter(([mount]) => mount === "/fax" || mount === "/company-ops"), [["/company-ops", true], ["/company-ops", true], ["/fax", true]]);
    /* nothing mounts them anywhere else: not the tenant's routers, not the application */
    const elsewhere = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js") && /faxLinesRoute|companyOverviewRoute|BackOfficeController|backOfficeStore/.test(fs.readFileSync(full, "utf8"))) elsewhere.push(path.relative(W.DIST, full));
        }
    };
    walk(W.DIST);
    assert.deepEqual(elsewhere.sort(), [
        "controllers/Admin/AdminAddonController.js", "controllers/Admin/BackOfficeController.js", "controllers/Admin/DidController.js", "controllers/Admin/PlansController.js",
        "helpers/backOfficeStore.js", "routers/Admin/companyOverviewRoute.js", "routers/Admin/faxLinesRoute.js", "routers/Admin/index.js",
    ]);
});

test("every new route carries the administrator's guard ITSELF, first - before its handler, and with no validator in front of it", () => {
    const chain = (router) => Object.fromEntries(router.stack.filter((layer) => layer.route).map((layer) => [
        `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`, layer.route.stack.map((step) => (step.handle === guard ? "admin" : "handler")),
    ]));
    assert.deepEqual(chain(faxLinesRoute), { "POST /lines": ["admin", "handler"], "POST /lines/carrier": ["admin", "handler"] });
    assert.deepEqual(chain(companyOverviewRoute), { "POST /overview": ["admin", "handler"] });
    /* and the routers have nothing but those routes in them */
    assert.equal(faxLinesRoute.stack.length, 2);
    assert.equal(companyOverviewRoute.stack.length, 1);
    /* the two older routes that carry it themselves still do; the add-on list is behind the mount's (above) */
    const first = (router, route) => router.stack.find((layer) => layer.route && `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}` === route).route.stack[0].handle;
    assert.equal(first(plansRoute, "POST /list"), guard);
    assert.equal(first(didRoute, "GET /inventory/list"), guard);
});

/* =============================================================================
 * Who is let through
 * ========================================================================== */

test("NEGATIVE CONTROL: a tenant's session reaches none of the new routes - nor does anybody else who is not staff - and nothing is read for them", async () => {
    await run(async () => {
        for (const [method, route, body] of NEW_ROUTES) {
            for (const [who, token] of NOT_STAFF()) {
                start();
                const out = await ask(method, `/api/admin${route}`, { token, body });
                assert.equal(out.status, 401, `${route} for ${who}`);
                assert.equal(JSON.stringify(out.body).includes("result"), false, `${route} for ${who}: no answer in the refusal`);
                assert.deepEqual(touched(), UNTOUCHED, `${route} for ${who}: nothing was read`);
            }
        }
    });
});

test("NEGATIVE CONTROL: the same sessions are refused by each route's OWN guard when nothing stands in front of the router", async () => {
    await run(async () => {
        for (const [method, route, body] of NEW_ROUTES) {
            for (const [who, token] of NOT_STAFF()) {
                start();
                const out = await ask(method, `/no-mount-guard${route}`, { token, body });
                assert.equal(out.status, 401, `${route} for ${who}`);
                assert.deepEqual(touched(), UNTOUCHED, `${route} for ${who}: nothing was read`);
            }
        }
    });
});

test("THE CONTROL FOR BOTH: with no guard at all the same tenant's session IS answered - so the refusals above are the guard's doing", async () => {
    await run(async () => {
        const tenant = session({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN" });
        for (const [method, route, body] of NEW_ROUTES) {
            start();
            const out = await ask(method, `/no-guard-at-all${route}`, { token: tenant, body });
            assert.equal(out.status, 200, route);
            assert.notDeepEqual(touched(), UNTOUCHED, `${route}: and something was read for it`);
        }
    });
});

test("the provider's administrator is let through to every new route, and answered", async () => {
    await run(async () => {
        const staff = session({ uuid: STAFF });
        start();
        const overview = await ask("POST", "/api/admin/company-ops/overview", { token: staff, body: { company_uuid: COMPANY } });
        assert.deepEqual([overview.status, overview.body.success, overview.body.message, Object.keys(overview.body.data)], [200, true, "Overview", ["company", "plan", "next_bill", "addons", "pending_request", "history"]]);
        const lines = await ask("POST", "/api/admin/fax/lines", { token: staff, body: {} });
        assert.deepEqual([lines.status, lines.body.success, lines.body.data.message, Object.keys(lines.body.data.result)], [200, true, "Success", ["total", "page", "limit", "included_pages", "rows"]]);
        assert.equal(lines.body.data.result.rows.length, 1);
        const carrier = await ask("POST", "/api/admin/fax/lines/carrier", { token: staff, body: { uuid: "did-1" } });
        assert.deepEqual([carrier.status, carrier.body], [200, { success: true, data: { message: "Success", result: { listed: true, status: "active", application: "conn-1" } } }]);
    });
});

test("the three lists whose rows the patch adds to are still the administrator's alone", async () => {
    await run(async () => {
        for (const [method, route, body] of EXTENDED_ROUTES) {
            for (const [who, token] of NOT_STAFF()) {
                start();
                const out = await ask(method, `/api/admin${route}`, { token, body });
                assert.equal(out.status, 401, `${route} for ${who}`);
                assert.deepEqual(touched(), UNTOUCHED, `${route} for ${who}: nothing was read`);
            }
            start();
            const out = await ask(method, `/api/admin${route}`, { token: session({ uuid: STAFF }), body });
            assert.equal(out.status, 200, `${route} for an administrator`);
        }
    });
});

/* =============================================================================
 * A body is read only after the guard
 * ========================================================================== */

test("somebody who is not staff is told nothing about what a route expects: a body that would be refused is answered 401, not 422", async () => {
    await run(async () => {
        const tenant = session({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN" });
        const WRONG = [["/company-ops/overview", {}], ["/fax/lines", { state: "everything" }], ["/fax/lines/carrier", {}]];
        for (const [route, body] of WRONG) {
            for (const token of [undefined, tenant]) {
                start();
                const out = await ask("POST", `/api/admin${route}`, { token, body });
                assert.equal(out.status, 401, route);
                assert.equal(/company_uuid|state must|uuid\b/.test(JSON.stringify(out.body)), false, `${route}: the refusal names no field`);
            }
            /* the administrator is told what is wrong, in a sentence */
            start();
            const out = await ask("POST", `/api/admin${route}`, { token: session({ uuid: STAFF }), body });
            assert.equal(out.status, 422, route);
            assert.deepEqual(Object.keys(out.body), ["success", "message"]);
            assert.equal(out.body.success, false);
        }
    });
});

test("a route the patch does not add is not there: the overview's router takes one path, the fax router two", async () => {
    await run(async () => {
        start();
        const staff = session({ uuid: STAFF });
        for (const [method, route] of [["GET", "/api/admin/fax/lines"], ["POST", "/api/admin/fax"], ["POST", "/api/admin/fax/lines/release"], ["DELETE", "/api/admin/fax/lines"], ["POST", "/api/admin/company-ops/overview/extra"], ["GET", "/api/admin/company-ops/overview"]]) {
            const out = await ask(method, route, { token: staff });
            assert.equal(out.status, 404, `${method} ${route}`);
        }
    });
});

test("an error inside a handler is answered in a sentence, with nothing of where it happened", async () => {
    await run(async () => {
        start();
        world.bo.linesFail = new Error("connect ECONNREFUSED 10.0.0.5:3306");
        let out;
        const lines = await allLines(async () => { out = await ask("POST", "/api/admin/fax/lines", { token: session({ uuid: STAFF }), body: {} }); });
        assert.equal(out.status >= 400, true);
        assert.equal(JSON.stringify(out.body).includes("backOfficeStore"), false, "no file name");
        assert.equal(/at .*\.js:\d+/.test(JSON.stringify(out.body)), false, "no stack");
        assert.equal(Array.isArray(lines), true);
    });
});
