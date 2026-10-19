"use strict";
/* MCM_SMART_LISTS_V1 - the PATCHED default-api contact router, loaded from a
 * copy of default-api (dist + links to its node_modules / vendor, no .env).
 *
 *   MCM_GW_APP_DIR=/tmp/copy/app node --test tests/gateway.test.cjs
 *
 * Checks: both forwarders are on the contact router (mounted at /api/contact),
 * POST only, behind the same AuthMiddleware as /group/list, refresh also
 * behind the edit permission (shadow mode, like /group/upsert); each forwards
 * the body + the caller to contact-api's matching route and passes the status
 * and body back; an unauthenticated POST through express answers 401, not 404.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");

const APP = process.env.MCM_GW_APP_DIR;
if (!APP) throw new Error("set MCM_GW_APP_DIR to the patched copy's app folder");
const DIST = path.join(APP, "dist");
process.chdir(APP); // dotenv reads ./.env: the copy has none, so no secret is loaded

const router = require(path.join(DIST, "routers", "contactRoute.js")).default;
const auth = require(path.join(DIST, "middlewares", "AuthMiddleware.js")).default;
const { ContactApiService } = require(path.join(DIST, "services", "ContactApiService.js"));
const express = require(path.join(APP, "node_modules", "express"));

const routes = router.stack.filter((l) => l.route);
const find = (p) => routes.filter((l) => l.route.path === p);

test("both forwarders are registered once, POST only, right after /group/delete", () => {
    for (const p of ["/group/smart/preview", "/group/smart/refresh"]) {
        const hits = find(p);
        assert.equal(hits.length, 1, p);
        assert.deepEqual(Object.keys(hits[0].route.methods), ["post"]);
    }
    const order = routes.map((l) => l.route.path);
    const at = order.indexOf("/group/delete");
    assert.deepEqual(order.slice(at + 1, at + 3), ["/group/smart/preview", "/group/smart/refresh"]);
});

test("AuthMiddleware first (the same function /group/list uses); refresh also carries the permission guard", () => {
    const list = find("/group/list")[0].route.stack.map((s) => s.handle);
    const upsert = find("/group/upsert")[0].route.stack.map((s) => s.handle);
    const preview = find("/group/smart/preview")[0].route.stack.map((s) => s.handle);
    const refresh = find("/group/smart/refresh")[0].route.stack.map((s) => s.handle);
    assert.equal(list[0], auth);
    assert.equal(preview[0], auth);
    assert.equal(refresh[0], auth);
    assert.equal(preview.length, 2, "auth + forwarder (read only, like /group/list)");
    assert.equal(refresh.length, 3, "auth + permission + forwarder (like /group/upsert)");
    assert.equal(upsert.length, 3);
});

test("each forwarder sends the body and the caller to contact-api's route and passes status and body back", async () => {
    const calls = [];
    const real = ContactApiService.callContactApi;
    ContactApiService.callContactApi = async (endpoint, method, data, user) => {
        calls.push({ endpoint, method, data, user });
        return { status: 200, data: { success: true, data: { count: 3 } } };
    };
    try {
        for (const [p, endpoint] of [["/group/smart/preview", "contact/group/smart/preview"], ["/group/smart/refresh", "contact/group/smart/refresh"]]) {
            const stack = find(p)[0].route.stack;
            const handler = stack[stack.length - 1].handle;
            const req = { body: { groupId: "g1" }, auth: { uuid: "u1", company_uuid: "c1" }, method: "POST", originalUrl: `/api/contact${p}` };
            const res = await new Promise((resolve) => {
                const r = { statusCode: 0, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; resolve(this); return this; }, headersSent: false };
                handler(req, r, (e) => resolve({ error: e }));
            });
            assert.equal(res.statusCode, 200);
            assert.deepEqual(res.body, { success: true, data: { count: 3 } });
            const c = calls[calls.length - 1];
            assert.deepEqual([c.endpoint, c.method, c.data, c.user], [endpoint, "POST", { groupId: "g1" }, { uuid: "u1", company_uuid: "c1" }]);
        }
    } finally {
        ContactApiService.callContactApi = real;
    }
});

function post(port, p, headers) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, path: p, method: "POST", headers: Object.assign({ "content-type": "application/json" }, headers || {}) }, (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
        });
        req.on("error", reject);
        req.end(JSON.stringify({ groupId: "0".repeat(24) }));
    });
}

test("through express at /api/contact: no token -> 401, bad token -> 401, unknown route -> 404", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/contact", router);
    const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
    try {
        const port = server.address().port;
        for (const p of ["/api/contact/group/smart/preview", "/api/contact/group/smart/refresh", "/api/contact/group/list"]) {
            assert.equal(await post(port, p), 401, p);
            assert.equal(await post(port, p, { authorization: "Bearer not-a-token" }), 401, `${p} bad token`);
        }
        assert.equal(await post(port, "/api/contact/group/smart/no-such-route-mcm"), 404);
    } finally {
        await new Promise((r) => server.close(r));
    }
});
