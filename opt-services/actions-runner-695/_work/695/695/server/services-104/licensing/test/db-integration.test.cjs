"use strict";
/* The real SQL: migration + backfill + store.sequelize.js + the service, against
   a THROWAWAY MySQL 8 holding stand-ins of the existing tables. Skipped unless
   LICENSING_TEST_DB is set, e.g.

     docker run -d --name lic-kit-test-mysql --tmpfs /var/lib/mysql -e MYSQL_ROOT_PASSWORD=kittest \
       -e MYSQL_DATABASE=lictest -p 127.0.0.1:33999:3306 mysql:8.0
     (load test/fixtures/existing-schema.sql, then migrations/001_licensing.sql)
     LICENSING_TEST_DB=mysql://root:kittest@127.0.0.1:33999/lictest node --test test/db-integration.test.cjs

   NEVER point this at a real database: it inserts and deletes rows. It refuses
   any database whose name does not end in "test". */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { LIB, key } = require("./world.cjs");

const URL_ = process.env.LICENSING_TEST_DB;
const NM = process.env.LICENSING_NODE_MODULES || "/var/www/prod/default-api/node_modules";
const skip = !URL_ ? "LICENSING_TEST_DB not set" : !/test$/.test(new URL(URL_).pathname) ? "refusing: database name must end in 'test'" : false;

test("DB: backfill, then every money path on real SQL, idempotent and co-termed", { skip }, async () => {
  const { Sequelize } = require(path.join(NM, "sequelize"));
  const s = new Sequelize(URL_, { logging: false, dialectModule: require(path.join(NM, "mysql2")) });
  const run = (sql, r) => s.query(sql, { replacements: r });
  const one = async (sql, r) => (await s.query(sql, { replacements: r, type: s.QueryTypes.SELECT }))[0];
  try {
    for (const t of ["roles", "licensing_addon_assignments", "licensing_sales_requests", "licensing_invoices", "licensing_payments", "licensing_orders", "wallet_entries", "license_plan_changes", "licensing_settings", "licensing_subscriptions", "company_audit_logs", "billings", "company_addons", "company_licenses", "sites", "cards", "addon_plan_overrides", "addon_catalogue", "plans", "users", "companies"]) await run(`DELETE FROM ${t}`);
    const C = "c0000000-0000-4000-8000-000000000001";
    await run(`INSERT INTO plans (uuid, plan_name, is_trial, cost, status) VALUES
      ('bp-std','Business phone Standard',1,:std,'A'), ('bp-pro','Business phone Pro',1,:pro,'A'), ('sell-adv','Sell Advanced',0,:adv,'A')`,
      { std: JSON.stringify([{ type: "MONTHLY", original_price: 20 }, { type: "YEARLY", original_price: 204 }]), pro: JSON.stringify([{ type: "MONTHLY", original_price: 32, discount_enabled: false, discount_price: 1 }, { type: "YEARLY", original_price: 326 }]), adv: JSON.stringify([{ type: "MONTHLY", original_price: 99 }]) });
    await run("UPDATE plans SET sales_led = 1 WHERE uuid = 'sell-adv'");
    await run("INSERT INTO addon_catalogue (uuid, addon_key, name, price, per) VALUES ('a1','ai_copilot','AI Copilot',15,'seat'), ('a2','bots','Advanced bots',0,'seat')");
    await run("INSERT INTO companies (uuid, name, db_name, plan_uuid, plan_duration, plan_expiration_date, plan_status, amount, licenses) VALUES (:C,'Acme','mcm_acme','bp-std',1,'2026-11-14','ACTIVE',235.000,3)", { C });
    await run(`INSERT INTO users (uuid, company_uuid, site_uuid, role, first_name, last_name, email, status) VALUES
      ('u-maya',:C,'site-ny','ADMIN','Maya','Patel','maya@acme.test','ACTIVE'), ('u-dan',:C,'site-ny','MANAGER','Daniel','Brooks','dan@acme.test','ACTIVE'), ('u-rita',:C,'site-ny','AGENT','Rita','Gomez','rita@acme.test','ACTIVE')`, { C });
    await run("INSERT INTO sites (uuid, company_uuid, name, state, timezone) VALUES ('site-ny', :C, 'New York', 'NY', 'America/New_York')", { C });
    await run("INSERT INTO cards (company_uuid, payment_method_id, last4, brand, exp_month, exp_year, is_primary) VALUES (:C, 'pm_card_visa', '4242', 'visa', 12, 2028, 1)", { C });
    await run("INSERT INTO company_licenses (uuid, user_uuid, company_uuid) VALUES ('l-maya','u-maya',:C), ('l-dan','u-dan',:C), ('l-rita','u-rita',:C)", { C });

    // backfill: report only writes nothing; apply writes; second apply writes nothing new
    const backfill = require(process.env.LICENSING_LIB ? path.join(LIB, "backfill.js") : path.join(__dirname, "..", "scripts", "backfill.js"));
    const log = console.log; console.log = () => {};
    try {
      await backfill.run(s, false);
      assert.equal((await one("SELECT COUNT(*) n FROM licensing_subscriptions")).n, 0);
      await backfill.run(s, true);
      await backfill.run(s, true);
    } finally { console.log = log; }
    const sub = await one("SELECT * FROM licensing_subscriptions WHERE company_uuid = :C", { C });
    assert.deepEqual([sub.cycle, String(sub.renewal_date instanceof Date ? sub.renewal_date.toISOString().slice(0, 10) : sub.renewal_date).slice(0, 10), sub.state, sub.main_plan_uuid], ["MONTHLY", "2026-11-14", "active", "bp-std"]);
    assert.equal((await one("SELECT COUNT(*) n FROM company_licenses WHERE plan_uuid = 'bp-std'")).n, 3);
    assert.equal((await one("SELECT COUNT(*) n FROM licensing_settings")).n, 1);

    // the service on the DB store
    const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
    const { createSimulatedGateway } = require(path.join(LIB, "gateway.simulated.js"));
    const { createLicensingService } = require(path.join(LIB, "licensingService.js"));
    let today = "2026-10-14";
    const gw = createSimulatedGateway();
    const svc = createLicensingService({ store: createSequelizeStore({ sequelize: s, groupsFor: async () => [] }), gateway: gw, clock: () => today, now: () => `${today}T12:00:00.000Z` });
    const owner = { orgId: C, personId: "u-maya", role: "owner", actorName: "Maya" };
    const loc = { orgId: C, personId: "u-dan", role: "location_admin", actorName: "Dan", locationIds: ["site-ny"] };

    const snap = (await svc.load(owner)).snapshot;
    assert.equal(snap.wallet.balanceCents, 23500);
    assert.equal(snap.seats.length, 3);
    assert.equal(snap.org.ownerPersonId, "u-maya");

    // 7.2 on SQL: full $32 from companies.amount, ledger + billings mirror
    const k = key("db");
    const up = await svc.changePersonPlan(owner, { seatId: "l-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: k });
    assert.equal(up.ok, true, up.message);
    assert.equal(Number((await one("SELECT amount FROM companies WHERE uuid = :C", { C })).amount), 203);
    assert.equal((await one("SELECT plan_uuid FROM company_licenses WHERE uuid = 'l-rita'")).plan_uuid, "bp-pro");
    assert.equal((await one("SELECT amount_cents FROM wallet_entries WHERE company_uuid = :C", { C })).amount_cents, -3200);
    const bill = await one("SELECT type, mode, amount, status FROM billings WHERE company_uuid = :C", { C });
    assert.deepEqual([bill.type, bill.mode, Number(bill.amount), bill.status], ["Plan Payment", "Wallet", 32, "Completed"]);
    // same key: nothing again
    const again = await svc.changePersonPlan(owner, { seatId: "l-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: k });
    assert.match(again.message, /Already done/);
    assert.equal(Number((await one("SELECT amount FROM companies WHERE uuid = :C", { C })).amount), 203);

    // downgrade asked "now" is scheduled; one live change per seat (unique index)
    const down = await svc.changePersonPlan(owner, { seatId: "l-rita", toPlanUuid: "bp-std", when: "now", idempotencyKey: key("db") });
    assert.equal(down.ok, true, down.message);
    await svc.changePersonPlan(owner, { seatId: "l-rita", toPlanUuid: "bp-std", when: "now", idempotencyKey: key("db") });
    assert.equal((await one("SELECT COUNT(*) n FROM license_plan_changes WHERE status = 'scheduled'")).n, 1);
    assert.equal((await one("SELECT plan_uuid FROM company_licenses WHERE uuid = 'l-rita'")).plan_uuid, "bp-pro");

    // co-termed seats on 30 Oct; add-on; contact-sales add-on (price 0) not sold; sales-led plan refused
    today = "2026-10-30";
    const seats = await svc.buySeats(owner, { planUuid: "bp-std", qty: 2, idempotencyKey: key("db") });
    assert.equal(seats.ok, true, seats.message);
    assert.equal((await one("SELECT amount_cents FROM licensing_payments ORDER BY id DESC LIMIT 1")).amount_cents, Math.round((4000 * 15) / 31));
    assert.equal((await svc.buyAddon(owner, { addonId: "ai_copilot", qty: 1, idempotencyKey: key("db") })).ok, true);
    assert.equal((await svc.buyAddon(owner, { addonId: "bots", qty: 1, idempotencyKey: key("db") })).code, "blocked");
    assert.equal((await svc.buySeats(owner, { planUuid: "sell-adv", qty: 1, idempotencyKey: key("db") })).code, "blocked");

    // invite into a free seat, accept, location admin sees no money
    const inv = await svc.invite(owner, { people: [{ name: "Ann", email: "rita@acme.test" }], role: "agent", locationId: "site-ny", groupId: null, planUuid: "bp-std", idempotencyKey: key("db") });
    assert.equal(inv.code, "conflict", "rita already holds a seat");
    const inv2 = await svc.invite(owner, { people: [{ name: "Ann", email: "ann@acme.test" }], role: "agent", locationId: "site-ny", groupId: null, planUuid: "bp-std", idempotencyKey: key("db") });
    assert.equal(inv2.ok, true, inv2.message);
    const ls = (await svc.load(loc)).snapshot;
    assert.equal(ls.showPrices, false);
    assert.equal(ls.payments.length + ls.invoices.length + ls.wallet.balanceCents, 0);

    // new actions on SQL: suspend a seat; change a role (role_uuid from the roles table, custom role cleared)
    await run("INSERT INTO roles (uuid, company_uuid, name) VALUES ('role-sub', NULL, 'SUB-ADMIN')");
    await run("UPDATE users SET custom_role_uuid = 'cr-x' WHERE uuid = 'u-rita'");
    assert.equal((await svc.setSeatStatus(owner, "l-rita", "suspended")).ok, true);
    assert.equal((await one("SELECT seat_status, is_license_revoked FROM company_licenses WHERE uuid = 'l-rita'")).seat_status, "suspended");
    assert.equal((await svc.setSeatStatus(owner, "l-rita", "assigned")).ok, true);
    assert.equal((await svc.setPersonRole(owner, "u-rita", "group_admin")).ok, true);
    const rr = await one("SELECT role, role_uuid, custom_role_uuid FROM users WHERE uuid = 'u-rita'");
    assert.deepEqual([rr.role, rr.role_uuid, rr.custom_role_uuid], ["SUB-ADMIN", "role-sub", null]);
    // add-on total: 1 -> 3 then down to 2
    assert.equal((await svc.buyAddon(owner, { addonId: "ai_copilot", qty: 3, idempotencyKey: key("db") })).ok, true);
    assert.equal((await svc.buyAddon(owner, { addonId: "ai_copilot", qty: 2, idempotencyKey: key("db") })).ok, true);
    assert.equal(Number((await one("SELECT SUM(qty) n FROM company_addons WHERE status = 'ACTIVE' AND addon_id = 'ai_copilot'")).n), 2);

    // top-up by card (simulated), idempotent
    const tk = key("db");
    await svc.topUp(owner, { amountCents: 5000, idempotencyKey: tk });
    await svc.topUp(owner, { amountCents: 5000, idempotencyKey: tk });
    assert.equal(gw.calls.filter((c) => c.op === "charge").length, 1);

    // renewal: scheduled downgrade applied first, then billed by card; second run nothing
    today = "2026-11-14";
    const r1 = await svc.runRenewals("2026-11-14");
    assert.equal(r1.length, 1, JSON.stringify(r1));
    assert.equal(r1[0].appliedChanges, 1);
    assert.equal((await one("SELECT plan_uuid FROM company_licenses WHERE uuid = 'l-rita'")).plan_uuid, "bp-std");
    assert.equal(r1[0].bill.totalCents, 5 * 2000 + 2 * 1500);
    const sub2 = await one("SELECT state, DATE_FORMAT(renewal_date, '%Y-%m-%d') d FROM licensing_subscriptions WHERE company_uuid = :C", { C });
    assert.deepEqual([sub2.state, sub2.d], ["active", "2026-12-14"]);
    assert.equal((await svc.runRenewals("2026-11-14")).length, 0);
    const acts = await one("SELECT COUNT(*) n FROM company_audit_logs WHERE entity_type = 'licensing'");
    assert.ok(acts.n > 5);
  } finally {
    await s.close();
  }
});
