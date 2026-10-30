"use strict";
/* Behaviour of the patched default-api modules against the unpatched ones, on
   in-memory fakes (no DB). PermissionTreeService, PlanEntitlementGuard and
   DialTierGuard are the REAL dist files (original copy vs patched copy). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { world, auth, setup, quiet, withEnv, res } = require("./harness.cjs");

const PEOPLE = ["A1", "A2", "A3", "O1", "X1", "B1", "D1"];
const ROUTES = ["/api/video/meeting", "/api/campaign/list", "/api/omni/inbox", "/api/crm/x"];

/* What the patched AuthMiddleware does before anything else. */
async function signIn(h, which, a) {
  if (which === "patched" && h.seat.mode() !== "off") await h.seat.attachSeatPlan(a);
  return a;
}

async function scenario(which, w) {
  const h = setup(w);
  const PTS = h.load(which, "services/PermissionTreeService.js").default;
  const PEG = h.load(which, "helpers/PlanEntitlementGuard.js");
  const DT = h.load(which, "helpers/DialTierGuard.js");
  const Plan = { findOne: async (o) => { const p = w.plans[o.where.uuid]; return p ? JSON.parse(JSON.stringify(p)) : null; } };
  const guard = DT.dialTierGuard({ Plan, CampaignApiService: { callCampaignApi: async () => ({ data: { data: { result: { dialMethod: "PREVIEW" } } } }) } });
  const out = {};
  const { out: console_ } = await quiet(async () => {
    for (const u of PEOPLE) {
      const a = await signIn(h, which, auth(w, u));
      const ctx = await PTS.contextForCaller(a);
      out[u] = { auth: a, tree: ctx.chosen, gate: {}, dial: null };
      for (const r of ROUTES) out[u].gate[r] = await PEG.planEntitlementCheck({ auth: a, method: "GET", originalUrl: r }, res());
      let nexted = false;
      const sent = await guard({ auth: a, body: { dialMethod: "PREDICTIVE" } }, res(), () => { nexted = true; });
      out[u].dial = nexted ? "allowed" : sent && sent.code;
    }
  });
  return { out, console: console_, logs: h.logs, storeCalls: w.calls.store, modelCalls: w.calls.models, h };
}

const ENFORCE = { PLAN_ENFORCE: "enforce", DIAL_TIER_ENFORCE: undefined };

for (const off of [undefined, "off", "OFF", "nonsense"]) {
  test(`LICENSING_SEAT_FEATURES=${off === undefined ? "(unset)" : off}: byte-identical behaviour to today, resolver never called`, () =>
    withEnv({ ...ENFORCE, LICENSING_SEAT_FEATURES: off }, async () => {
      const wa = world(), wb = world();
      const a = await scenario("orig", wa);
      const b = await scenario("patched", wb);
      assert.equal(b.h.seat.mode(), "off");
      assert.deepEqual(b.out, a.out);
      assert.deepEqual(b.console, a.console);
      assert.deepEqual(b.modelCalls, a.modelCalls, "the same DB reads in the same order");
      assert.equal(b.storeCalls, 0, "the seat store is never touched");
      assert.deepEqual(b.logs, []);
      for (const u of PEOPLE) assert.deepEqual(Object.keys(b.out[u].auth).filter((k) => k.startsWith("seat_")), []);
    }));
}

test("report: decisions identical to today, 'would differ' lines name the seat-plan differences, nothing changes", () =>
  withEnv({ ...ENFORCE, LICENSING_SEAT_FEATURES: "report" }, async () => {
    const a = await scenario("orig", world());
    const w = world();
    const b = await scenario("patched", w);
    for (const u of PEOPLE) {
      const { seat_plan_report_uuid, ...rest } = b.out[u].auth;
      assert.deepEqual(rest, a.out[u].auth, u + " auth otherwise unchanged");
      assert.equal(b.out[u].auth.seat_plan_uuid, undefined, "report never sets seat_plan_uuid");
      assert.deepEqual(b.out[u].tree, a.out[u].tree, u + " permission tree unchanged");
      assert.deepEqual(b.out[u].gate, a.out[u].gate, u + " plan gate unchanged");
      assert.equal(b.out[u].dial, a.out[u].dial, u + " dial tier unchanged");
    }
    assert.equal(b.out.A1.auth.seat_plan_report_uuid, "PRO");
    assert.equal(b.out.B1.auth.seat_plan_report_uuid, "PRO", "report covers licensing companies that have not opted in");
    assert.equal(b.out.O1.auth.seat_plan_report_uuid, undefined, "owner: company plan");
    assert.equal(b.out.D1.auth.seat_plan_report_uuid, undefined, "no licensing subscription: company plan");
    const lines = b.logs.map((l) => JSON.parse(l.replace(/^seatFeatures: would differ /, "")));
    assert.ok(b.logs.every((l) => l.startsWith("seatFeatures: would differ {")));
    const has = (pt, user, key) => lines.some((l) => l.point === pt && l.user === user && l.key === key);
    assert.ok(has("permission_tree", "A1", "video.IS_SHOW"), "A1 role tree would gain video");
    assert.ok(has("plan_guard", "A1", "video.IS_SHOW"), "A1 /api/video would be allowed");
    assert.ok(has("plan_guard", "A1", "omni_channel.IS_SHOW"), "A1's own add-on would open omni");
    assert.ok(has("dial_tier", "A1", "campaign.dial_mode"));
    assert.ok(has("permission_tree", "X1", "video.IS_SHOW"), "X1 custom role would be clamped to Basic");
    assert.ok(!lines.some((l) => ["A2", "A3", "O1", "D1"].includes(l.user)), "no lines for people who would not change");
    const l = lines.find((x) => x.point === "permission_tree" && x.user === "A1");
    assert.deepEqual([l.company, l.company_plan, l.seat_plan, l.company_value, l.seat_value], ["C1", "BASIC", "PRO", false, true]);
    // a second identical request is not logged again (dedupe), so the log cannot flood
    const n = b.logs.length;
    const PTS = b.h.load("patched", "services/PermissionTreeService.js").default;
    await PTS.contextForCaller(b.out.A1.auth);
    assert.equal(b.logs.length, n);
  }));

test("on + company opted in: the seat plan decides the person's features", () =>
  withEnv({ ...ENFORCE, LICENSING_SEAT_FEATURES: "on" }, async () => {
    const a = await scenario("orig", world());
    const b = await scenario("patched", world());
    const A1 = b.out.A1;
    assert.equal(A1.auth.seat_plan_uuid, "PRO");
    assert.equal(A1.auth.plan_uuid, "BASIC", "req.auth.plan_uuid stays the company plan");
    assert.deepEqual(A1.auth.plan_features, a.out.A1.auth.plan_features, "company plan_features untouched");
    assert.equal(A1.tree.tree.video.IS_SHOW, true, "role_features(PRO, agent)");
    assert.equal(a.out.A1.tree.tree.video.IS_SHOW, false, "today: role_features(BASIC, agent)");
    assert.equal(A1.gate["/api/video/meeting"], null, "video gate passes on the Pro seat");
    assert.equal(a.out.A1.gate["/api/video/meeting"].code, 403, "today: refused on the Basic company plan");
    assert.equal(A1.gate["/api/omni/inbox"], null, "A1's own add-on (omni) is on");
    assert.equal(A1.gate["/api/crm/x"], null, "account add-on (integration) is on for the seat tree");
    assert.equal(A1.dial, "allowed", "Predictive allowed on the Pro seat");
    assert.equal(a.out.A1.dial, 403);
    // people who keep the company plan behave exactly as today
    for (const u of ["A2", "A3", "O1", "B1", "D1"]) {
      assert.equal(b.out[u].auth.seat_plan_uuid, undefined, u);
      assert.deepEqual(b.out[u].tree, a.out[u].tree, u + " tree");
      assert.deepEqual(b.out[u].gate, a.out[u].gate, u + " gate");
      assert.equal(b.out[u].dial, a.out[u].dial, u + " dial");
    }
    // X1: custom role in a Pro company, seat on Basic -> clamped to role_features(BASIC, ADMIN)
    assert.equal(b.out.X1.auth.seat_plan_uuid, "BASIC");
    assert.equal(a.out.X1.tree.tree.video.IS_SHOW, true);
    assert.equal(b.out.X1.tree.source, "custom_role");
    assert.equal(b.out.X1.tree.tree.video.IS_SHOW, false, "custom role cannot exceed the lower seat plan");
    assert.equal(b.out.X1.tree.tree.calls.MAKE, true);
    assert.equal(b.out.X1.gate["/api/video/meeting"].code, 403);
    assert.deepEqual(b.logs, [], "on mode does not log 'would differ'");
  }));

test("on: an add-on assigned to one person is not given to another person on the same seat plan", () =>
  withEnv({ ...ENFORCE, LICENSING_SEAT_FEATURES: "on" }, async () => {
    const w = world();
    w.seats.push({ id: 20, company_uuid: "C1", user_uuid: "A9", plan_uuid: "PRO", seat_status: "assigned", is_license_revoked: 0 });
    const h = setup(w);
    const PEG = h.load("patched", "helpers/PlanEntitlementGuard.js");
    const a9 = auth(w, "A9");
    await h.seat.attachSeatPlan(a9);
    assert.equal(a9.seat_plan_uuid, "PRO");
    const r = await quiet(() => PEG.planEntitlementCheck({ auth: a9, method: "GET", originalUrl: "/api/omni/x" }, res()));
    assert.equal(r.value.code, 403, "omni is A1's add-on, not A9's");
    const r2 = await quiet(() => PEG.planEntitlementCheck({ auth: a9, method: "GET", originalUrl: "/api/crm/x" }, res()));
    assert.equal(r2.value, null, "per:'account' add-on applies to everyone");
  }));

test("on but company NOT opted in (or no licensing subscription): company plan, as today", () =>
  withEnv({ ...ENFORCE, LICENSING_SEAT_FEATURES: "on" }, async () => {
    const w = world();
    const h = setup(w);
    for (const u of ["B1", "D1"]) {
      const a = auth(w, u);
      const before = JSON.parse(JSON.stringify(a));
      await h.seat.attachSeatPlan(a);
      assert.deepEqual(a, before, u);
    }
    w.companies.C2.seat_features = 1; // a pilot org opts in: one row
    h.seat.clearCache("C2");
    const b1 = auth(w, "B1");
    await h.seat.attachSeatPlan(b1);
    assert.equal(b1.seat_plan_uuid, "PRO");
  }));
