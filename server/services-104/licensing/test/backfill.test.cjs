"use strict";
/* The backfill's decisions (no database), and that the installed DB store and
   renewal job load without touching a database. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { LIB } = require("./world.cjs");
const BACKFILL = process.env.LICENSING_LIB ? path.join(LIB, "backfill.js") : path.join(__dirname, "..", "scripts", "backfill.js");
const { planFor } = require(BACKFILL);

const company = (over = {}) => Object.assign({ uuid: "c1", plan_uuid: "bp-std", plan_duration: 1, plan_expiration_date: "2026-11-14", plan_status: "ACTIVE", is_trial: "N", licenses: 4, licences_without_plan: 4, licence_rows: 4, owner_has_licence: 1 }, over);

test("backfill: every licence gets the company plan; one renewal date from the plan expiry", () => {
  const p = planFor(company(), false);
  assert.deepEqual(p.writes.find((w) => w.what === "license_plan"), { what: "license_plan", count: 4, plan: "bp-std" });
  const sub = p.writes.find((w) => w.what === "subscription");
  assert.deepEqual([sub.cycle, sub.renewal, sub.state, sub.mainPlan], ["MONTHLY", "2026-11-14", "active", "bp-std"]);
  assert.equal(p.report.length, 0);
});

test("backfill: yearly, trial, expired; unsupported durations and missing expiry are reported, not written", () => {
  assert.equal(planFor(company({ plan_duration: 12 }), false).writes.find((w) => w.what === "subscription").cycle, "YEARLY");
  const t = planFor(company({ is_trial: "Y" }), false).writes.find((w) => w.what === "subscription");
  assert.deepEqual([t.state, t.trialEnd], ["trial", "2026-11-14"]);
  assert.equal(planFor(company({ plan_status: "EXPIRED" }), false).writes.find((w) => w.what === "subscription").state, "hold");
  const q = planFor(company({ plan_duration: 3 }), false);
  assert.ok(!q.writes.some((w) => w.what === "subscription"));
  assert.match(q.report.join(), /not monthly or yearly/);
  assert.match(planFor(company({ plan_expiration_date: null }), false).report.join(), /no plan_expiration_date/);
});

test("backfill: idempotent - an existing subscription is left alone; mismatches are only reported", () => {
  const p = planFor(company({ licences_without_plan: 0, licence_rows: 3, owner_has_licence: 0 }), true);
  assert.ok(!p.writes.some((w) => w.what === "subscription" || w.what === "license_plan"));
  assert.equal(p.report.length, 2);
  assert.deepEqual(planFor(company({ plan_uuid: null }), false).writes, []);
});

test("the DB store, gateway picker and renewal job load without a database", () => {
  const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
  const s = createSequelizeStore();
  for (const m of ["withOrgLock", "listSeats", "debitWallet", "insertPayment", "findOrderByKey", "mirrorBilling", "listGroups"]) assert.equal(typeof s[m], "function", m);
  const { getGateway } = require(path.join(LIB, "gateway.js"));
  assert.equal(getGateway("simulated").simulated, true);
  assert.equal(getGateway("nope").disabled, true, "an unknown gateway is NO gateway (fail closed)");
  const job = require(path.join(LIB, "renewalJob.js"));
  const was = process.env.LICENSING_RENEWAL_CRON;
  delete process.env.LICENSING_RENEWAL_CRON;
  assert.equal(job.cronEnabled(), false, "off unless set");
  process.env.LICENSING_RENEWAL_CRON = "on";
  assert.equal(job.cronEnabled(), true);
  if (was === undefined) delete process.env.LICENSING_RENEWAL_CRON; else process.env.LICENSING_RENEWAL_CRON = was;
});

test("the memory store and the DB store expose the same interface", () => {
  const { createMemoryStore } = require(path.join(__dirname, "..", "lib", "store.memory.js"));
  const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
  const mem = Object.keys(createMemoryStore()).filter((k) => !k.startsWith("_") && k !== "addOrg" && k !== "createPerson");
  const sql = new Set(Object.keys(createSequelizeStore()));
  assert.deepEqual(mem.filter((k) => !sql.has(k)), []);
});
