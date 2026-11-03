"use strict";
/* The HTTP layer: paths, status codes, Idempotency-Key header, Super Admin read
   only, and that the body can never choose the organization. Runs the real
   express from default-api's node_modules (LICENSING_NODE_MODULES) over the
   in-memory service; skipped when express is not there. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const http = require("http");
const { makeWorld, key, LIB } = require("./world.cjs");

const NM = process.env.LICENSING_NODE_MODULES || "/var/www/prod/default-api/node_modules";
let express = null;
try { express = require(path.join(NM, "express")); } catch (e) { express = null; }
const { buildRouters } = require(path.join(LIB, "licensingRoutes.js"));

async function serve(w, who) {
  const app = express();
  const ctxs = { owner: w.owner, loc: w.locAdmin, agent: w.agent };
  const { router, adminRouter } = buildRouters({ express, service: w.svc, resolveContext: async (req) => ctxs[req.headers["x-test-as"] || who] || null });
  app.use("/api/licensing", router);
  app.use("/api/admin/licensing", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: Object.assign({ "content-type": "application/json" }, headers), body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  return { call, close: () => new Promise((r) => server.close(r)) };
}

test("routes: snapshot, buy with Idempotency-Key header, repeat is not charged, codes map to HTTP", { skip: !express && "express not found" }, async () => {
  const w = makeWorld();
  const s = await serve(w, "owner");
  try {
    const snap = await s.call("GET", "/api/licensing/snapshot");
    assert.equal(snap.status, 200);
    assert.equal(snap.body.snapshot.org.id, "org-acme");
    const k = key("http");
    const a = await s.call("POST", "/api/licensing/seats/buy", { planUuid: "bp-pro", qty: 1, orgId: "someone-else" }, { "Idempotency-Key": k });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const wallet = w.org().walletCents;
    const b = await s.call("POST", "/api/licensing/seats/buy", { planUuid: "bp-pro", qty: 1 }, { "Idempotency-Key": k });
    assert.equal(b.status, 200);
    assert.equal(w.org().walletCents, wallet);
    assert.equal((await s.call("POST", "/api/licensing/seats/buy", { planUuid: "bp-pro", qty: 1 })).status, 422, "no key");
    assert.equal((await s.call("POST", "/api/licensing/seats/buy", { planUuid: "sell-adv", qty: 1, idempotencyKey: key() })).status, 403, "sales-led");
    w.org().walletCents = 0;
    const short = await s.call("POST", "/api/licensing/seats/s-rita/change-plan", { toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() });
    assert.equal(short.status, 402);
    assert.equal(short.body.code, "short_credits");
    /* The person chose to pay by card on the screen: the wallet is empty, and the change still goes through on the card. */
    const byCard = await s.call("POST", "/api/licensing/seats/s-rita/change-plan", { toPlanUuid: "bp-pro", when: "now", payWith: "card", idempotencyKey: key() });
    assert.equal(byCard.status, 200, JSON.stringify(byCard.body));
    const agent = await s.call("POST", "/api/licensing/wallet/top-up", { amountCents: 5000, idempotencyKey: key() }, { "x-test-as": "agent" });
    assert.equal(agent.status, 403);
    const locSnap = await s.call("GET", "/api/licensing/snapshot", null, { "x-test-as": "loc" });
    assert.equal(locSnap.body.snapshot.showPrices, false);
    const st = await s.call("POST", "/api/licensing/seats/s-daniel/status", { status: "suspended" });
    assert.equal(st.status, 200, JSON.stringify(st.body));
    assert.deepEqual(Object.keys(st.body).sort(), ["message", "ok", "snapshot"]);
    assert.equal((await s.call("POST", "/api/licensing/seats/s-daniel/status", { status: "suspended" })).status, 422);
    const ro = await s.call("POST", "/api/licensing/people/rita/role", { role: "group_admin" });
    assert.equal(ro.status, 200, JSON.stringify(ro.body));
    assert.equal((await s.call("POST", "/api/licensing/people/maya/role", { role: "agent" })).status, 403);
    const sa = await s.call("GET", "/api/admin/licensing/organizations");
    assert.equal(sa.status, 200);
    assert.equal(sa.body.organizations.length, 1);
    const one = await s.call("GET", "/api/admin/licensing/organizations/org-acme");
    assert.equal(one.body.snapshot.org.id, "org-acme");
    assert.equal((await s.call("GET", "/api/licensing/snapshot", null, { "x-test-as": "nobody" })).status, 403);
  } finally {
    await s.close();
  }
});
