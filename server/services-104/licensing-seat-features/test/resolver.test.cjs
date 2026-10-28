"use strict";
/* seatPlan.js on its own: fallbacks, errors, cache, owner, the portal payload (F)
   and video (G). In-memory store; no DB. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { world, auth, setup, quiet, withEnv } = require("./harness.cjs");

const ON = { LICENSING_SEAT_FEATURES: "on" };

test("seat plan resolved for an assigned seat (also a legacy row with seat_status NULL)", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    assert.deepEqual(await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true }), { plan_uuid: "PRO", source: "seat", seat_status: "assigned" });
    assert.equal((await h.seat.seatPlanFor("C1", "A8", "BASIC", { requireOptIn: true })).source, "seat");
  }));

for (const [who, why] of [["A2", "no seat row"], ["A3", "is_license_revoked = 1"], ["A4", "seat unassigned"], ["A7", "seat_status revoked"], ["A5", "seat plan deleted"], ["A6", "seat plan status D"], ["ZZ", "unknown person"]]) {
  test(`falls back to the company plan: ${why}`, () =>
    withEnv(ON, async () => {
      const w = world(); const h = setup(w);
      const r = await h.seat.seatPlanFor("C1", who, "BASIC", { requireOptIn: true });
      assert.equal(r.source, "company");
      assert.equal(r.plan_uuid, "BASIC");
      const a = auth(w, who); const before = JSON.parse(JSON.stringify(a));
      await h.seat.attachSeatPlan(a);
      assert.deepEqual(a, before, "req.auth untouched: the person keeps the company plan");
    }));
}

for (const failing of ["companyFacts", "seatRows", "planRow", "all"]) {
  test(`a lookup error (${failing}) falls back to the company plan, never throws, never blocks`, () =>
    withEnv(ON, async () => {
      const w = world(); w.failStore = failing; const h = setup(w);
      const { value, out } = await quiet(() => h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true }));
      assert.deepEqual(value, { plan_uuid: "BASIC", source: "company", seat_status: null });
      assert.ok(out.some((l) => /seatFeatures: seat lookup failed, using the company plan/.test(l)));
      const a = auth(w, "A1"); const before = JSON.parse(JSON.stringify(a));
      await quiet(() => h.seat.attachSeatPlan(a));
      assert.deepEqual(a, before);
    }));
}

test("missing 002 migration (unknown column) = company plan; recovers after the short error TTL", () =>
  withEnv(ON, async () => {
    const w = world(); w.failStore = "companyFacts"; const h = setup(w);
    await quiet(() => h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true }));
    w.failStore = null;
    assert.equal((await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true })).source, "company", "error cached for a few seconds");
    h.tick(11 * 1000);
    assert.equal((await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true })).source, "seat");
  }));

test("an add-on lookup error drops only the add-on overlay", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true });
    w.failStore = "addonKeys";
    const a = auth(w, "A1"); await h.seat.attachSeatPlan(a);
    const { value } = await quiet(() => h.seat.guardTree(a, {}, null, "video.IS_SHOW", () => ({ ok: true }), "GET /api/video"));
    assert.equal(value.tree.video.IS_SHOW, true);
    assert.equal(value.tree.omni_channel.IS_SHOW, false);
  }));

test("cached for 60 s per company:user; clearCache(company) forgets it", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true });
    const n = w.calls.store;
    await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true });
    assert.equal(w.calls.store, n, "second lookup served from cache");
    w.seats.find((s) => s.user_uuid === "A1").is_license_revoked = 1;
    assert.equal((await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true })).source, "seat", "still cached");
    h.seat.clearCache("C1");
    assert.equal((await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true })).source, "company", "revoke seen after clearCache");
    w.seats.find((s) => s.user_uuid === "A1").is_license_revoked = 0;
    h.tick(61 * 1000);
    assert.equal((await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true })).source, "seat", "and after the TTL");
  }));

test("PermissionTreeService.clearCache also clears the seat cache (patched copy)", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    const PTS = h.load("patched", "services/PermissionTreeService.js").default;
    await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true });
    w.seats.find((s) => s.user_uuid === "A1").plan_uuid = "OFF";
    PTS.clearCache("C1");
    assert.equal((await h.seat.seatPlanFor("C1", "A1", "BASIC", { requireOptIn: true })).source, "company");
  }));

test("the owner always resolves to the company plan, even with a seat row on another plan", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    const o = auth(w, "O1"); await h.seat.attachSeatPlan(o);
    assert.equal(o.seat_plan_uuid, undefined);
    const ud = { role_data: { permission: { a: 1 } } };
    await h.seat.userInfoOverlay(o, ud);
    assert.deepEqual(ud, { role_data: { permission: { a: 1 } }, seat_plan: { uuid: "BASIC", plan_name: null, source: "company" } });
    assert.deepEqual(await h.seat.videoFeatures(o, "C1", { IS_SHOW: false }), { IS_SHOW: false });
  }));

test("guests and AI bots are never looked up", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    for (const type of ["guest", "aiBot"]) { const a = auth(w, "A1", { type }); await h.seat.attachSeatPlan(a); assert.equal(a.seat_plan_uuid, undefined); }
    assert.equal(w.calls.store, 0);
  }));

test("F user info, on: the person's own trees; company_info is not passed in and not changed", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    const a = auth(w, "A1"); await h.seat.attachSeatPlan(a);
    const ud = { role_data: { name: "Agent", permission: w.roleFeatures["BASIC|r-agent"] }, custom_role_data: null };
    await h.seat.userInfoOverlay(a, ud);
    assert.equal(ud.role_data.permission.plan_features.video.IS_SHOW, true);
    assert.deepEqual(ud.seat_plan, { uuid: "PRO", plan_name: "Pro", source: "seat" });
    assert.equal(ud.seat_plan_features.plan_features.video.max_participants, 100);
    assert.equal(ud.seat_plan_features.plan_features.omni_channel.IS_SHOW, true, "own add-on");
    assert.equal(ud.seat_plan_features.plan_features.integration.IS_SHOW, true, "account add-on");
    const a2 = auth(w, "A2"); await h.seat.attachSeatPlan(a2);
    const ud2 = { role_data: { permission: w.roleFeatures["BASIC|r-agent"] } };
    await h.seat.userInfoOverlay(a2, ud2);
    assert.equal(ud2.role_data.permission.plan_features.video.IS_SHOW, false, "no seat: company plan's tree");
    assert.equal(ud2.seat_plan.source, "company");
    assert.equal(ud2.seat_plan_features, undefined, "portal falls back to company_info.plan_features");
  }));

test("F user info, custom role clamped to a lower seat plan (X1)", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    const x = auth(w, "X1"); await h.seat.attachSeatPlan(x);
    const ud = { role_data: null, custom_role_data: { permission: JSON.parse(JSON.stringify(w.customRoles["CR1|C3"])) } };
    await h.seat.userInfoOverlay(x, ud);
    assert.equal(ud.custom_role_data.permission.plan_features.video.IS_SHOW, false);
    assert.equal(ud.custom_role_data.permission.plan_features.calls.MAKE, true);
  }));

test("F and G in report mode change nothing and log", () =>
  withEnv({ LICENSING_SEAT_FEATURES: "report" }, async () => {
    const w = world(); const h = setup(w);
    const a = auth(w, "A1"); await h.seat.attachSeatPlan(a);
    const ud = { role_data: { permission: JSON.parse(JSON.stringify(w.roleFeatures["BASIC|r-agent"])) } };
    const before = JSON.parse(JSON.stringify(ud));
    await h.seat.userInfoOverlay(a, ud);
    assert.deepEqual(ud, before);
    const cur = { IS_SHOW: false, max_participants: 10 };
    assert.equal(await h.seat.videoFeatures({ ...auth(w, "A1") }, "C1", cur), cur);
    assert.ok(h.logs.some((l) => /"point":"user_info.role"/.test(l) && /"key":"video.IS_SHOW"/.test(l)));
    assert.ok(h.logs.some((l) => /"point":"video"/.test(l) && /max_participants/.test(l)));
  }));

test("G video, on: seat plan's video for a member of the meeting's company only", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    const cur = { IS_SHOW: false, max_participants: 10 };
    assert.deepEqual(await h.seat.videoFeatures(auth(w, "A1"), "C1", cur), { IS_SHOW: true, max_participants: 100 });
    assert.equal(await h.seat.videoFeatures(auth(w, "A1"), "C3", cur), cur, "another company's meeting");
    assert.equal(await h.seat.videoFeatures(auth(w, "A2"), "C1", cur), cur, "no seat");
    assert.equal(await h.seat.videoFeatures(undefined, "C1", cur), cur, "anonymous join");
  }));

test("mode(): only 'on' and 'report' switch anything on", () => {
  const h = setup(world());
  for (const [v, m] of [[undefined, "off"], ["", "off"], ["off", "off"], ["ON", "on"], [" report ", "report"], ["enforce", "off"], ["1", "off"], ["true", "off"]]) {
    if (v === undefined) delete process.env.LICENSING_SEAT_FEATURES; else process.env.LICENSING_SEAT_FEATURES = v;
    assert.equal(h.seat.mode(), m, String(v));
  }
  delete process.env.LICENSING_SEAT_FEATURES;
});

test("company-level fields are never written: plan_uuid, plan_features, amount, plan_status stay", () =>
  withEnv(ON, async () => {
    const w = world(); const h = setup(w);
    for (const u of ["A1", "X1", "A2", "O1"]) {
      const a = auth(w, u);
      const before = JSON.parse(JSON.stringify(a));
      await h.seat.attachSeatPlan(a);
      for (const k of Object.keys(before)) assert.deepEqual(a[k], before[k], u + "." + k);
      assert.deepEqual(Object.keys(a).filter((k) => !(k in before)), a.seat_plan_uuid ? ["seat_plan_uuid"] : []);
    }
  }));
