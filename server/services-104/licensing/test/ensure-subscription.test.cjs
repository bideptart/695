"use strict";
/* ensureSubscription: a company made by the existing sign-up AFTER the go-live
   backfill gets the backfill's subscription the first time Licensing reads it.
   Same decision as backfill.planFor, written only when a subscription is, once. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { makeWorld, LIB } = require("./world.cjs");
const BACKFILL = process.env.LICENSING_LIB ? path.join(LIB, "backfill.js") : path.join(__dirname, "..", "scripts", "backfill.js");
const { planFor } = require(BACKFILL);
const ES = require(path.join(LIB, "ensureSubscription.js"));

/* What /api/signup leaves behind: plan columns on companies, the owner's own
   licence row (no plan_uuid yet), companies.licenses = seats bought. */
const signedUp = (company = {}, seats = null) => ({
  subscription: null,
  company: Object.assign({ plan_uuid: "bp-pro", plan_duration: 1, plan_expiration_date: "2026-11-14", plan_status: "ACTIVE", is_trial: "N", licenses: 3 }, company),
  seats: seats || [{ id: "s-maya", personId: "maya", planUuid: null, status: "assigned", boughtAt: "2026-10-14" }],
});

test("ensure: the decision IS backfill.planFor", () => {
  const rows = [
    { uuid: "c1", plan_uuid: "p", plan_duration: 1, plan_expiration_date: "2026-11-14", plan_status: "ACTIVE", is_trial: "N", licenses: 2, licences_without_plan: 1, licence_rows: 1, owner_has_licence: 1 },
    { uuid: "c2", plan_uuid: "p", plan_duration: 12, plan_expiration_date: "2027-10-14", plan_status: "ACTIVE", is_trial: "Y", licenses: 1, licences_without_plan: 0, licence_rows: 1, owner_has_licence: 1 },
    { uuid: "c3", plan_uuid: "p", plan_duration: 3, plan_expiration_date: "2027-01-14", plan_status: "ACTIVE", is_trial: "N", licenses: 1, licences_without_plan: 0, licence_rows: 1, owner_has_licence: 1 },
    { uuid: "c4", plan_uuid: null },
  ];
  for (const r of rows) assert.deepEqual(ES.decide(r, false), planFor(r, false));
  assert.equal(ES.writesSubscription(ES.decide(rows[0], false)), true);
  assert.equal(ES.writesSubscription(ES.decide(rows[2], false)), false, "3-month plans are reported, not written");
  assert.equal(ES.writesSubscription(ES.decide(rows[3], false)), false);
});

test("ensure: a new paid sign-up gets its subscription, plan on every licence, and the seats it paid for - on the owner's first snapshot", async () => {
  const w = makeWorld({ org: signedUp() });
  assert.equal(await w.store.getSubscription("org-acme"), null);
  const r = await w.svc.load(w.owner);
  assert.equal(r.ok, true);
  const sub = await w.store.getSubscription("org-acme");
  assert.deepEqual([sub.cycle, sub.renewal, sub.state, sub.mainPlanUuid], ["MONTHLY", "2026-11-14", "active", "bp-pro"]);
  const seats = await w.store.listSeats("org-acme");
  assert.equal(seats.length, 3, "1 owner seat + 2 paid seats added");
  assert.ok(seats.every((s) => s.planUuid === "bp-pro"));
  assert.equal(seats.filter((s) => s.personId === "maya").length, 1, "the owner keeps exactly one seat");
  assert.equal(r.snapshot.subscription.mainPlanUuid, "bp-pro", "the same answer already carries the subscription");
  assert.equal(w.org().activity.filter((a) => a.action === "Subscription set up").length, 1);
});

test("ensure: idempotent - a second load writes nothing", async () => {
  const w = makeWorld({ org: signedUp() });
  await w.svc.load(w.owner);
  const seats = (await w.store.listSeats("org-acme")).length;
  const again = await w.store.ensureSubscription("org-acme");
  assert.equal(again.created, false);
  await w.svc.load(w.owner);
  assert.equal((await w.store.listSeats("org-acme")).length, seats);
  assert.equal(w.org().activity.filter((a) => a.action === "Subscription set up").length, 1);
});

test("ensure: a trial sign-up becomes a trial ending on the plan expiry; yearly stays yearly", async () => {
  const t = makeWorld({ org: signedUp({ is_trial: "Y", licenses: 1, plan_expiration_date: "2026-10-28" }) });
  await t.svc.load(t.owner);
  const sub = await t.store.getSubscription("org-acme");
  assert.deepEqual([sub.state, sub.trialEnd, sub.renewal], ["trial", "2026-10-28", "2026-10-28"]);
  assert.equal((await t.store.listSeats("org-acme")).length, 1);
  const y = makeWorld({ org: signedUp({ plan_duration: 12, plan_expiration_date: "2027-10-14" }) });
  await y.svc.load(y.owner);
  assert.equal((await y.store.getSubscription("org-acme")).cycle, "YEARLY");
});

test("ensure: what the backfill only reports is left untouched (no plan, 3-month, no expiry)", async () => {
  for (const company of [{ plan_uuid: null }, { plan_duration: 3 }, { plan_expiration_date: null }]) {
    const w = makeWorld({ org: signedUp(company) });
    const r = await w.svc.load(w.owner);
    assert.equal(r.ok, true);
    assert.equal(await w.store.getSubscription("org-acme"), null);
    const seats = await w.store.listSeats("org-acme");
    assert.equal(seats.length, 1);
    assert.equal(seats[0].planUuid, null, "no licence is touched either");
  }
});

test("ensure: the Super Admin's read never writes; an existing subscription is never touched", async () => {
  const w = makeWorld({ org: signedUp() });
  await w.svc.load(w.superAdmin, "org-acme");
  assert.equal(await w.store.getSubscription("org-acme"), null);
  const live = makeWorld();
  const before = await live.store.getSubscription("org-acme");
  await live.svc.load(live.owner);
  assert.deepEqual(await live.store.getSubscription("org-acme"), before);
  assert.equal((await live.store.listSeats("org-acme")).length, 4);
});

test("ensure: a failing ensure never breaks the snapshot", async () => {
  const w = makeWorld({ org: signedUp() });
  w.store.ensureSubscription = async () => { throw new Error("db down"); };
  const err = console.error;
  console.error = () => {};
  try {
    const r = await w.svc.load(w.owner);
    assert.equal(r.ok, true);
  } finally {
    console.error = err;
  }
});

/* The DB function against a recording fake: what it asks, in which order, and what it writes. */
function fakeSequelize({ company, hasSub = false, exists = true }) {
  const log = [];
  return {
    log,
    QueryTypes: { SELECT: "SELECT" },
    async transaction(fn) { log.push("BEGIN"); const r = await fn({ id: "tx" }); log.push("COMMIT"); return r; },
    async query(sql, opts = {}) {
      const text = sql.replace(/\s+/g, " ").trim();
      log.push({ sql: text, replacements: opts.replacements, tx: !!opts.transaction });
      if (/FROM companies WHERE uuid = :c AND deleted_at IS NULL FOR UPDATE/.test(text)) return exists ? [{ uuid: "c1" }] : [];
      if (/^SELECT company_uuid FROM licensing_subscriptions/.test(text)) return hasSub ? [{ company_uuid: "c1" }] : [];
      if (/licences_without_plan/.test(text)) return company ? [company] : [];
      return [{ affectedRows: 1 }, 1];
    },
  };
}
const row = (over = {}) => Object.assign({ uuid: "c1", plan_uuid: "bp-pro", plan_duration: 12, plan_expiration_date: new Date("2027-10-14T00:00:00Z"), plan_status: "ACTIVE", is_trial: "N", licenses: 2, licences_without_plan: 1, licence_rows: 1, owner_has_licence: 1 }, over);

test("ensure (DB): locks the company first, re-checks under the lock, then writes the backfill rows in one transaction", async () => {
  const s = fakeSequelize({ company: row() });
  const r = await ES.ensureSubscription("c1", { sequelize: s });
  assert.equal(r.created, true);
  const sqls = s.log.filter((x) => typeof x === "object").map((x) => x.sql);
  assert.match(sqls[0], /FOR UPDATE/);
  assert.match(sqls[1], /licensing_subscriptions/);
  assert.ok(s.log.filter((x) => typeof x === "object").every((x) => x.tx), "every statement inside the transaction");
  const sub = s.log.find((x) => typeof x === "object" && /INSERT IGNORE INTO licensing_subscriptions/.test(x.sql));
  assert.deepEqual([sub.replacements.cycle, sub.replacements.renewal, sub.replacements.state, sub.replacements.plan], ["YEARLY", "2027-10-14", "active", "bp-pro"]);
  assert.ok(sqls.some((q) => /UPDATE company_licenses SET plan_uuid/.test(q)));
  const seat = s.log.find((x) => typeof x === "object" && /INSERT INTO company_licenses/.test(x.sql));
  assert.equal(seat.replacements.event, ES.SEAT_EVENT);
  assert.ok(sqls.some((q) => /INSERT IGNORE INTO licensing_settings/.test(q)));
  assert.deepEqual([s.log[0], s.log[s.log.length - 1]], ["BEGIN", "COMMIT"]);
});

test("ensure (DB): writes nothing when a subscription exists, the company is gone, or the backfill would only report", async () => {
  for (const s of [fakeSequelize({ company: row(), hasSub: true }), fakeSequelize({ company: row(), exists: false }), fakeSequelize({ company: row({ plan_duration: 6 }) }), fakeSequelize({ company: row({ plan_uuid: null }) })]) {
    const r = await ES.ensureSubscription("c1", { sequelize: s });
    assert.equal(r.created, false);
    assert.ok(!s.log.some((x) => typeof x === "object" && /^(INSERT|UPDATE)/.test(x.sql)), JSON.stringify(r));
  }
  assert.deepEqual(await ES.ensureSubscription("", { sequelize: fakeSequelize({}) }), { created: false, report: ["no company"] });
});

test("ensure: the DB store exposes it and the installer ships it", () => {
  const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
  assert.equal(typeof createSequelizeStore().ensureSubscription, "function");
  const fs = require("fs");
  const kit = path.join(__dirname, "..");
  assert.match(fs.readFileSync(path.join(kit, "patch_dist.py"), "utf8"), /"helpers\/licensing\/ensureSubscription\.js": "lib\/ensureSubscription\.js"/);
  assert.match(fs.readFileSync(path.join(kit, "apply-licensing.sh"), "utf8"), /HELPERS="[^"]*\bensureSubscription\b/);
});
