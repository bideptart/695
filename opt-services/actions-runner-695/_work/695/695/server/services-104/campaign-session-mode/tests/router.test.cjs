"use strict";
/* MCM_CAMPAIGN_SESSION_MODE_V1 - the PATCHED router, loaded from a copy of
 * default-api (dist + links to its node_modules / vendor, no .env).
 *
 *   MCM_APP_DIR=/tmp/copy/app node --test tests/router.test.cjs
 *
 * Checks that /campaign-session is on the user router (mounted at /api/user),
 * behind the very AuthMiddleware function update-status uses, with the
 * kit's handler; and that an unauthenticated POST through express answers
 * 401 (not 404) - no database is reached on that path.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");

const APP = process.env.MCM_APP_DIR;
if (!APP) throw new Error("set MCM_APP_DIR to the patched copy's app folder");
const DIST = path.join(APP, "dist");
process.chdir(APP); // dotenv reads ./.env: the copy has none, so no secret is loaded

const router = require(path.join(DIST, "routers", "userRoute.js")).default;
const auth = require(path.join(DIST, "middlewares", "AuthMiddleware.js")).default;
const handler = require(path.join(DIST, "mcm-campaign-session.js"));
const express = require(path.join(APP, "node_modules", "express"));

const routes = router.stack.filter((l) => l.route);
const find = (p) => routes.filter((l) => l.route.path === p);

test("POST /campaign-session is registered once, POST only", () => {
    const hits = find("/campaign-session");
    assert.equal(hits.length, 1);
    assert.deepEqual(Object.keys(hits[0].route.methods), ["post"]);
});

test("it is guarded by the same AuthMiddleware as update-status, first in the chain", () => {
    const mine = find("/campaign-session")[0].route.stack.map((s) => s.handle);
    const theirs = find("/update-status")[0].route.stack.map((s) => s.handle);
    assert.equal(mine[0], auth);
    assert.equal(theirs[0], auth);
    assert.equal(mine.length, 2);
    assert.equal(typeof handler.campaignSession, "function");
});

test("the route sits right after update-status (unique anchor)", () => {
    const order = routes.map((l) => l.route.path);
    assert.equal(order[order.indexOf("/update-status") + 1], "/campaign-session");
});

function post(port, p, headers) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, path: p, method: "POST", headers: Object.assign({ "content-type": "application/json" }, headers || {}) }, (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
        });
        req.on("error", reject);
        req.end(JSON.stringify({ mode: "protected", campaign_id: "c1" }));
    });
}

test("through express at /api/user: no token -> 401, bad token -> 401, unknown route -> 404", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/user", router);
    const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
    try {
        const port = server.address().port;
        assert.equal(await post(port, "/api/user/campaign-session"), 401);
        assert.equal(await post(port, "/api/user/campaign-session", { authorization: "Bearer not-a-token" }), 401);
        assert.equal(await post(port, "/api/user/update-status"), 401);
        assert.equal(await post(port, "/api/user/no-such-route-mcm"), 404);
    }
    finally {
        await new Promise((r) => server.close(r));
    }
});
