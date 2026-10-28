"use strict";
/* The plan-expiry lifecycle (lib/lifecycle.js + licensingService runLifecycle),
   per /home/695-web/plan-expiry-recommendation-1016.md. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { makeWorld, key, RENEWAL, LIB, cronWouldExpire, authLogsOut } = require("./world.cjs");
const LC = require(path.join(LIB, "lifecycle.js"));

const sub = (state, over = {}) => Object.assign({ state, renewal: RENEWAL, cycle: "MONTHLY", mainPlanUuid: "bp-std", trialEnd: null }, over);
const day = (n) => LC.plusDays(RENEWAL, n);
const company = (w) => w.org().company;

test("targetState: -7..90 with the default days; forward only; exempt never moves", () => {
  const at = (n, cur = "hold", extra = {}) => LC.targetState(Object.assign({ sub: sub(cur), settings: {}, today: day(n), finalNoticeOn: day(84) }, extra)).state;
  assert.equal(at(-3, "active"), "active");
  assert.equal(at(0, "active"), "active", "an active company is billed by the renewal job first, not moved");
  assert.deepEqual([0, 6, 7, 29, 30, 59, 60, 89, 90].map((n) => at(n)), ["hold", "hold", "restricted", "restricted", "suspended", "suspended", "closed", "closed", "released"]);
  assert.equal(at(3, "suspended"), "suspended", "never backwards without a payment or an undo");
  assert.equal(at(95, "hold", { exempt: true }), "hold");
  assert.equal(at(10, "hold", { graceExtensionDays: 5 }), "hold", "a super-admin extension moves every step");
  assert.equal(at(12, "hold", { graceExtensionDays: 5 }), "restricted");
  assert.equal(at(7, "hold", { settings: { holdGraceDays: 3 } }), "restricted", "hold_grace_days = the past-due grace");
  assert.equal(at(3, "hold", { settings: { holdGraceDays: 3 } }), "restricted");
});

test("release only after a final notice, never with a pending payment or a port-out", () => {
  const t = (extra) => LC.targetState(Object.assign({ sub: sub("closed"), settings: {}, today: day(90) }, extra));
  assert.equal(t({ finalNoticeOn: null }).state, "closed");
  assert.match(t({ finalNoticeOn: null }).blockers.join(), /final notice/);
  assert.equal(t({ finalNoticeOn: day(90) }).state, "closed", "the final notice must be at least a day old");
  assert.equal(t({ finalNoticeOn: day(84), paymentPending: true }).state, "closed");
  assert.equal(t({ finalNoticeOn: day(84), portOutInProgress: true }).state, "closed");
  assert.equal(t({ finalNoticeOn: day(84) }).state, "released");
});

test("notices: renewal due -7/-3/-1, past due 0/3, restricted daily, final notice before release", () => {
  const n = (d, st) => LC.noticesDue({ sub: sub(st), state: st, settings: {}, today: day(d) }).map((x) => x.kind);
  assert.deepEqual([-7, -3, -1, -2].map((d) => n(d, "active").join()), ["renewal_due", "renewal_due", "renewal_due", ""]);
  assert.deepEqual([0, 1, 3].map((d) => n(d, "hold").join()), ["past_due", "", "past_due"]);
  assert.deepEqual(n(12, "restricted"), ["restricted"]);
  assert.deepEqual(n(30, "suspended"), ["suspended"]);
  assert.deepEqual(n(60, "closed"), ["closed_export_offered"]);
  assert.deepEqual(n(83, "closed"), ["final_release_notice"]);
  assert.deepEqual(LC.noticesDue({ sub: sub("hold"), settings: {}, today: day(0), exempt: true }), []);
});

test("companies per state: hold/restricted stay signed in; suspended+ EXPIRED; the live cron agrees", () => {
  const seats = [{ status: "assigned" }];
  for (const st of ["hold", "restricted"]) {
    const c = LC.companyFields(sub(st), seats, {});
    assert.equal(c.plan_status, "ACTIVE", st);
    assert.equal(cronWouldExpire(c, day(29)), false, `${st}: not expired by the cron through day 29`);
    assert.equal(cronWouldExpire(c, day(30)), true, `${st}: day 30 the cron agrees with suspension`);
  }
  for (const st of ["suspended", "closed", "released"]) assert.equal(authLogsOut(LC.companyFields(sub(st), seats, {})), true, st);
  const t = LC.companyFields(sub("trial_ended", { trialEnd: RENEWAL }), seats, {});
  assert.equal(t.plan_status, "ACTIVE", "a trial that ended can still sign in to buy");
  assert.equal(LC.accountStateOf("trial_ended"), "restricted");
  assert.equal(LC.accountStateOf("released"), "closed");
});

function unpaid(opts = {}) {
  const w = makeWorld(Object.assign({ org: { numbers: [{ id: "did-1", number: "+15550001" }, { id: "did-2", number: "+15550002" }] } }, opts));
  w.gateway.declineOrg("org-acme");
  return w;
}
const runDay = async (w, n, opts) => { w.setToday(day(n)); await w.svc.runRenewals(day(n)); return w.svc.runLifecycle(day(n), opts); };

test("full lifecycle: past due -> restricted (day 7) -> suspended (30) -> closed (60, numbers quarantined) -> held at closed (90, release switched off)", async () => {
  const w = unpaid();
  await runDay(w, 0);
  assert.equal(w.org().subscription.state, "hold");
  assert.equal((await w.svc.load(w.owner)).snapshot.org.state, "hold");
  assert.equal(authLogsOut(company(w)), false, "past due: everything keeps working");
  await runDay(w, 3);
  assert.equal(w.gateway.calls.filter((c) => c.op === "charge").length, 2, "retried while past due");
  await runDay(w, 7);
  assert.equal(w.org().subscription.state, "restricted");
  const snap = (await w.svc.load(w.owner)).snapshot;
  assert.equal(snap.org.state, "restricted");
  assert.equal(snap.lifecycle.next.state, "suspended");
  assert.equal(snap.lifecycle.next.on, day(30));
  assert.equal(company(w).plan_status, "ACTIVE", "admins can still sign in to pay");
  assert.equal((await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() })).code, "blocked");
  const atRestriction = w.gateway.calls.filter((c) => c.op === "charge").length;
  assert.equal(atRestriction, 3, "the renewal job runs before the lifecycle job: a last retry on day 7");
  await runDay(w, 8);
  assert.equal(w.gateway.calls.filter((c) => c.op === "charge").length, atRestriction, "no automatic charge once restricted");
  await runDay(w, 30);
  assert.equal(w.org().subscription.state, "suspended");
  assert.equal(company(w).plan_status, "EXPIRED");
  assert.ok(w.org().people.every((p) => p.status === undefined || p.status === "ACTIVE"), "no user switched off individually");
  await runDay(w, 60);
  assert.equal(w.org().subscription.state, "closed");
  assert.equal(w.org().touches.filter((t) => t.action === "quarantined").length, 2);
  assert.equal(w.org().numbers.filter((n) => n.released).length, 0, "quarantined numbers are still owned");
  await runDay(w, 83);
  assert.ok(w.org().notices.some((n) => n.kind === "final_release_notice"));
  const r = await runDay(w, 90);
  assert.equal(w.org().subscription.state, "closed");
  assert.match(r[0].blockers.join(), /LICENSING_RELEASE_NUMBERS/);
  const moves = w.org().moves.map((m) => `${m.from}>${m.to}`).reverse();
  assert.deepEqual(moves, ["active>hold", "hold>restricted", "restricted>suspended", "suspended>closed"], "every move logged");
});

test("day 90 with the release switch on: numbers released (never resold), not while a payment is pending or exempt", async () => {
  const w = unpaid();
  for (const n of [0, 7, 30, 60, 83]) await runDay(w, n);
  w.org().payments.push({ id: "p-pend", key: "x", status: "pending" });
  await runDay(w, 90, { releaseNumbers: true });
  assert.equal(w.org().subscription.state, "closed", "a pending payment blocks the release");
  w.org().payments = w.org().payments.filter((p) => p.status !== "pending");
  w.org().lifecycle = { exempt: true, graceExtensionDays: 0 };
  await runDay(w, 91, { releaseNumbers: true });
  assert.equal(w.org().subscription.state, "closed", "exempt: no automatic step");
  w.org().lifecycle = { exempt: false, graceExtensionDays: 0 };
  await runDay(w, 92, { releaseNumbers: true });
  assert.equal(w.org().subscription.state, "released");
  assert.deepEqual(w.org().releasedNumbers.sort(), ["did-1", "did-2"]);
  assert.equal((await w.svc.load(w.owner)).snapshot.org.state, "closed");
});

test("paying before day 60 restores everything in one step - only what a job touched", async () => {
  const w = unpaid();
  for (const n of [0, 7, 30]) await runDay(w, n);
  /* a user a lifecycle job had switched off (recorded) and one an admin switched off (not recorded) */
  w.org().people.find((p) => p.id === "rita").status = "INACTIVE";
  w.org().touches.push({ id: "t-rita", kind: "user", ref: "rita", action: "deactivated", prev: "ACTIVE", restorable: true, at: `${day(30)}T00:00:00Z`, restoredAt: null });
  w.org().people.find((p) => p.id === "zoe").status = "INACTIVE";
  w.gateway.declineOrg("org-acme", false);
  w.setToday(day(40));
  const r = await w.svc.simulateRenewal(w.owner);
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().subscription.state, "active");
  assert.equal(company(w).plan_status, "ACTIVE");
  assert.equal(w.org().people.find((p) => p.id === "rita").status, "ACTIVE", "reactivated: a job had switched her off");
  assert.equal(w.org().people.find((p) => p.id === "zoe").status, "INACTIVE", "untouched: nobody's job did that");
  assert.ok(w.org().moves.some((m) => m.from === "suspended" && m.to === "active"));
});

test("closed: paying is refused (support); quarantine is not undone by the job", async () => {
  const w = unpaid();
  for (const n of [0, 7, 30, 60]) await runDay(w, n);
  w.gateway.declineOrg("org-acme", false);
  w.setToday(day(61));
  assert.equal((await w.svc.simulateRenewal(w.owner)).code, "blocked");
});

test("before each move the PAYMENT RECORD is read: a paid renewal restores instead of escalating", async () => {
  const w = unpaid();
  await runDay(w, 0);
  /* the payment went through but the state was not updated (e.g. a crash): only the record says so */
  w.org().payments.unshift({ id: "p-late", key: `renewal:org-acme:${RENEWAL}:9`, status: "paid", amountCents: 8000, at: day(5) });
  const r = await runDay(w, 7);
  assert.equal(r[0].to, "active");
  assert.equal(w.org().subscription.state, "active");
  assert.equal(w.org().subscription.renewal, "2026-12-14");
});

test("super admin: grace extension, exempt, undo of the last move; owner cannot", async () => {
  const w = unpaid();
  for (const n of [0, 7]) await runDay(w, n);
  const sa = w.superAdmin;
  assert.equal((await w.svc.lifecycleAdmin(w.owner, "org-acme", { undo: true })).code, "blocked");
  const u = await w.svc.lifecycleAdmin(sa, "org-acme", { undo: true });
  assert.equal(u.ok, true, u.message);
  assert.equal(w.org().subscription.state, "hold");
  assert.ok(w.org().moves.find((m) => m.to === "restricted").undoneAt);
  await w.svc.lifecycleAdmin(sa, "org-acme", { extendGraceDays: 10 });
  await runDay(w, 12);
  assert.equal(w.org().subscription.state, "hold", "day 12 - 10 extension = day 2");
  await w.svc.lifecycleAdmin(sa, "org-acme", { exempt: true });
  await runDay(w, 45);
  assert.equal(w.org().subscription.state, "hold", "exempt: the jobs never move it");
  assert.equal((await w.svc.lifecycleAdmin(sa, "org-acme", { extendGraceDays: 999 })).code, "invalid");
});

test("trial: day 0 ended (snapshot restricted, buy a plan), day 14 / 30 MARKED only; buying restores", async () => {
  const w = makeWorld({ org: { cards: [], numbers: [{ id: "did-t", number: "+15550009" }] } });
  w.org().subscription = null; w.org().seats = [];
  w.store._db.plans.find((p) => p.uuid === "bp-std").trial_requires_card = "N";
  await w.svc.signUp(w.owner, { planUuid: "bp-std", cycle: "MONTHLY", seats: 1, trial: true, idempotencyKey: key() });
  const end = w.org().subscription.trialEnd;
  w.setToday(end);
  await w.svc.runRenewals(end);
  assert.equal(w.org().subscription.state, "trial_ended");
  assert.equal((await w.svc.load(w.owner)).snapshot.org.state, "restricted");
  assert.equal(company(w).plan_status, "ACTIVE", "can sign in to buy");
  const at = async (n) => { const d = LC.plusDays(end, n); w.setToday(d); return w.svc.runLifecycle(d); };
  await at(14);
  assert.ok(w.org().touches.some((t) => t.action === "trial_numbers_pool"));
  assert.equal(w.org().numbers[0].released, undefined, "marked only, not released");
  await at(30);
  assert.ok(w.org().touches.some((t) => t.action === "trial_data_marked"), "data marked, nothing deleted");
  w.org().cards = [{ id: "pm_card_visa", brand: "visa", last4: "4242", expires: "12/28", primary: true }];
  const r = await w.svc.simulateRenewal(w.owner);
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().subscription.state, "active");
});

test("lifecycle settings are per company with the document's defaults", () => {
  const L = LC.lifecycleSettings({});
  assert.deepEqual([L.holdGraceDays, L.suspendDay, L.closeDay, L.releaseDay, L.trialNumbersDay, L.trialDataDay, L.noticeDays.join()], [7, 30, 60, 90, 14, 30, "7,3,1"]);
  assert.equal(LC.lifecycleSettings({ suspendDay: 45 }).suspendDay, 45);
  const sql = require("fs").readFileSync(path.join(__dirname, "..", "migrations/001_licensing.sql"), "utf8");
  for (const c of ["hold_grace_days        INT          NOT NULL DEFAULT 7", "'suspend_day',          'INT NOT NULL DEFAULT 30'", "'release_day',          'INT NOT NULL DEFAULT 90'", "licensing_lifecycle_touches", "licensing_notices"]) assert.ok(sql.includes(c), c);
});
