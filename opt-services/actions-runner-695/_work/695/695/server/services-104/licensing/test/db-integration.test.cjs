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
    for (const t of ["custom_roles", "roles", "licensing_addon_assignments", "licensing_sales_requests", "licensing_invoices", "licensing_payments", "licensing_orders", "wallet_entries", "license_plan_changes", "licensing_settings", "licensing_subscriptions", "company_audit_logs", "billings", "company_addons", "company_licenses", "sites", "cards", "addon_plan_overrides", "addon_catalogue", "plans", "users", "companies"]) await run(`DELETE FROM ${t}`);
    const C = "c0000000-0000-4000-8000-000000000001";
    await run(`INSERT INTO plans (uuid, plan_name, is_trial, cost, status) VALUES
      ('bp-std','Business phone Standard',0,:std,'A'), ('bp-pro','Business phone Pro',0,:pro,'A'), ('sell-adv','Sell Advanced',0,:adv,'A')`,
      { std: JSON.stringify([{ type: "MONTHLY", original_price: 20 }, { type: "YEARLY", original_price: 204 }]), pro: JSON.stringify([{ type: "MONTHLY", original_price: 32, discount_enabled: false, discount_price: 1 }, { type: "YEARLY", original_price: 326 }]), adv: JSON.stringify([{ type: "MONTHLY", original_price: 99 }]) });
    await run("UPDATE plans SET sales_led = 1 WHERE uuid = 'sell-adv'");
    await run("INSERT INTO addon_catalogue (uuid, addon_key, name, price, per) VALUES ('a1','ai_copilot','AI Copilot',15,'seat'), ('a2','bots','Advanced bots',0,'seat')");
    await run("UPDATE plans SET trial_period = 14 WHERE uuid = 'bp-pro'");
    await run("INSERT INTO companies (uuid, name, db_name, plan_uuid, plan_duration, plan_expiration_date, plan_status, amount, licenses, country) VALUES (:C,'Acme','mcm_acme','bp-std',1,'2026-11-14','ACTIVE',235.000,4,'US')", { C });
    await run("INSERT INTO roles (uuid, company_uuid, name) VALUES ('role-admin','PREDEFINED','ADMIN'), ('role-agent','PREDEFINED','AGENT'), ('role-mgr','PREDEFINED','MANAGER')");
    await run("INSERT INTO custom_roles (uuid, company_uuid, name, role_uuid) VALUES ('cr-dead', :C, 'ADMIN', 'no-such-role')", { C });
    /* an OLDER row whose free text says ADMIN but whose custom role no longer resolves: must not be the owner */
    await run(`INSERT INTO users (uuid, company_uuid, site_uuid, role, role_uuid, custom_role_uuid, first_name, last_name, email, status, created_at) VALUES
      ('u-fake',:C,'site-ny','ADMIN',NULL,'cr-dead','Old','Custom','old@acme.test','ACTIVE','2020-01-01'),
      ('u-maya',:C,'site-ny','ADMIN','role-admin',NULL,'Maya','Patel','maya@acme.test','ACTIVE','2021-01-01'),
      ('u-dan',:C,'site-ny','AGENT','role-mgr',NULL,'Daniel','Brooks','dan@acme.test','ACTIVE','2021-01-02'),
      ('u-rita',:C,'site-ny','AGENT','role-agent',NULL,'Rita','Gomez','rita@acme.test','ACTIVE','2021-01-03')`, { C });
    await run("INSERT INTO sites (uuid, company_uuid, name, address, city, state, country, postal_code, timezone) VALUES ('site-ny', :C, 'New York', '', 'New York', 'NY', 'US', '10001', 'America/New_York')", { C });
    /* a non-primary card with only an encrypted card_id, and the primary one with a leading-zero last4 */
    await run("INSERT INTO cards (company_uuid, card_id, payment_method_id, last4, brand, exp_month, exp_year, is_primary) VALUES (:C, 'enc:xyz', NULL, 1111, 'visa', 1, 2029, 0), (:C, NULL, 'pm_card_visa', 123, 'visa', 12, 2028, 1)", { C });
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
    assert.equal((await one("SELECT COUNT(*) n FROM company_licenses WHERE plan_uuid = 'bp-std'")).n, 4);
    assert.equal((await one("SELECT COUNT(*) n FROM licensing_settings")).n, 1);
    /* companies.licenses was 4 with 3 rows: one free seat added, nothing lost */
    assert.equal((await one("SELECT COUNT(*) n FROM company_licenses WHERE company_uuid = :C AND seat_status = 'unassigned'", { C })).n, 1);
    assert.equal(Number((await one("SELECT licenses FROM companies WHERE uuid = :C", { C })).licenses), 4);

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
    assert.equal(snap.seats.length, 4);
    assert.equal(snap.org.ownerPersonId, "u-maya", "D: resolved by role, not by the text of an older row");
    assert.equal(snap.people.find((p) => p.id === "u-dan").role, "location_admin", "D: role_uuid MANAGER wins over text AGENT");
    assert.equal(snap.people.find((p) => p.id === "u-fake").role, "agent", "D: dead custom role is not ADMIN");
    assert.deepEqual(snap.cards.map((c) => [c.id, c.last4, c.primary]), [["pm_card_visa", "0123", true]], "G: no card_id rows; last4 padded");
    assert.deepEqual(snap.settings.trialPlanUuids, ["bp-pro"], "E: trial_period > 0");

    /* C: a debit larger than the balance moves nothing and writes no ledger row */
    const st = createSequelizeStore({ sequelize: s });
    assert.equal(await st.debitWallet(C, 999999999, { key: "too-much-1", kind: "charge", note: "x" }), null);
    assert.equal((await one("SELECT COUNT(*) n FROM wallet_entries WHERE idempotency_key = 'too-much-1'")).n, 0);
    assert.equal(Number((await one("SELECT amount FROM companies WHERE uuid = :C", { C })).amount), 235);

    /* F: a location on strict MySQL (NOT NULL city/country/postal_code) */
    const loc0 = await svc.createLocation(owner, { name: "Denver", address: "1 Main", region: "CO", timezone: "America/Denver", adminPersonId: null });
    assert.equal(loc0.ok, true, loc0.message);
    const den = await one("SELECT city, country, postal_code FROM sites WHERE name = 'Denver'");
    assert.deepEqual([den.city, den.country, den.postal_code], ["Unknown", "US", ""]);

    /* B: the guard's own SQL, against this database */
    const { createBillingGuard } = require(path.join(LIB, "billingGuard.js"));
    const guard = createBillingGuard({ isLicensed: async (c) => (await s.query("SELECT 1 AS x FROM licensing_subscriptions WHERE company_uuid = :c LIMIT 1", { replacements: { c }, type: s.QueryTypes.SELECT })).length > 0 });
    const res = { code: 0, status(c) { this.code = c; return this; }, json() { return this; } };
    await guard({ auth: { company_uuid: C } }, res, () => {});
    assert.equal(res.code, 409);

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
    await run("INSERT INTO roles (uuid, company_uuid, name) VALUES ('role-sub', 'PREDEFINED', 'SUB-ADMIN')");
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
    assert.equal(r1[0].bill.totalCents, 6 * 2000 + 2 * 1500);
    const sub2 = await one("SELECT state, DATE_FORMAT(renewal_date, '%Y-%m-%d') d FROM licensing_subscriptions WHERE company_uuid = :C", { C });
    assert.deepEqual([sub2.state, sub2.d], ["active", "2026-12-14"]);
    /* A: companies written back in the same transaction; the live cron's predicate does not expire it */
    const co = await one("SELECT plan_status, DATE_FORMAT(plan_expiration_date, '%Y-%m-%d') e, plan_uuid, plan_duration, licenses, is_trial FROM companies WHERE uuid = :C", { C });
    assert.deepEqual([co.plan_status, co.e, co.plan_uuid, co.plan_duration, co.licenses, co.is_trial], ["ACTIVE", "2026-12-14", "bp-std", 1, 6, "N"]);
    assert.equal((await one("SELECT COUNT(*) n FROM companies WHERE uuid = :C AND plan_status = 'ACTIVE' AND plan_expiration_date < '2026-11-15'", { C })).n, 0);
    assert.equal((await svc.runRenewals("2026-11-14")).length, 0);
    const acts = await one("SELECT COUNT(*) n FROM company_audit_logs WHERE entity_type = 'licensing'");
    assert.ok(acts.n > 5);
  } finally {
    await s.close();
  }
});


/* Owner decision 4: with patch_wallet_atomic.py installed, a top-up cannot erase
   a licensing debit. Runs the ACTUAL patched webhook lines (taken from a patched
   scratch copy of PaymentController.js) against the throwaway MySQL, next to
   the live lines, which do erase it. */
test("DB: Add Fund / auto-recharge after a kit debit - live code erases the debit, patched code keeps it", { skip }, async () => {
  const fs = require("fs");
  const os = require("os");
  const { execFileSync } = require("child_process");
  const SOURCE = process.env.LICENSING_SOURCE_DIST || "/var/www/prod/default-api/dist";
  const rel = "controllers/Stripe/PaymentController.js";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lic-wallet-"));
  const { copyPristine, pristineText } = require("./pristine.cjs");
  copyPristine(dir, [rel, "controllers/DID/DidwwController.js", "controllers/DID/DidwwControllerOwn.js"]);
  execFileSync("python3", [path.join(__dirname, "..", "patch_wallet_atomic.py"), dir]);
  const live = pristineText(rel);
  const patched = fs.readFileSync(path.join(dir, rel), "utf8");
  fs.rmSync(dir, { recursive: true, force: true });
  const block = (src, start, endLine) => {
    const i = src.indexOf(start);
    assert.ok(i >= 0, start);
    const j = src.indexOf(endLine, i) + endLine.length;
    return src.slice(i, j).replace(/\byield /g, "await ");
  };
  const run = (code) => new Function("company", "amount", "updatedWalletAmount", `return (async () => { ${code} })();`);
  const liveAddFund = run(block(live, "company.amount = updatedWalletAmount;", "yield company.save();"));
  const newAddFund = run(block(patched, "/*MCM_WALLET_ATOMIC_V1 add the top-up", "yield company.reload();"));
  const liveAuto = run(block(live, "const totalAmount = (Number(company.amount) + Number(amount));", "yield company.update({ amount: totalAmount });"));
  const newAuto = run(block(patched, "/*MCM_WALLET_ATOMIC_V1 atomic add", "const totalAmount = Number(company.amount);"));

  const { Sequelize, DataTypes } = require(path.join(NM, "sequelize"));
  const s = new Sequelize(URL_, { logging: false, dialectModule: require(path.join(NM, "mysql2")) });
  const Company = s.define("Company", { uuid: { type: DataTypes.STRING(36), primaryKey: true }, amount: DataTypes.DECIMAL(15, 3) }, { tableName: "companies", timestamps: false });
  const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
  const store = createSequelizeStore({ sequelize: s });
  const W = "c0000000-0000-4000-8000-0000000000ff";
  const amountOf = async () => Number((await Company.findByPk(W)).amount);
  const scenario = async (webhook, kind) => {
    await s.query("DELETE FROM wallet_entries WHERE company_uuid = :W", { replacements: { W } });
    await s.query("DELETE FROM companies WHERE uuid = :W", { replacements: { W } });
    await s.query("INSERT INTO companies (uuid, name, amount) VALUES (:W, 'Wallet test', 100.000)", { replacements: { W } });
    const company = await Company.findByPk(W);                   // the webhook's instance, read first
    const updatedWalletAmount = 100 + 50;                        // Add Fund intent: balance at intent time + top-up
    assert.equal(await store.debitWallet(W, 3000, { key: `kit-debit-${kind}-${Math.random()}`, kind: "charge", note: "seat" }), 7000, "the kit debit");
    await webhook(company, 50, updatedWalletAmount);
    return amountOf();
  };
  try {
    assert.equal(await scenario(liveAddFund, "a1"), 150, "LIVE Add Fund: the $30 debit is erased");
    assert.equal(await scenario(newAddFund, "a2"), 120, "PATCHED Add Fund: 100 - 30 + 50");
    assert.equal(await scenario(liveAuto, "b1"), 150, "LIVE auto-recharge: the debit is erased");
    assert.equal(await scenario(newAuto, "b2"), 120, "PATCHED auto-recharge keeps it");
  } finally {
    await s.query("DELETE FROM wallet_entries WHERE company_uuid = :W", { replacements: { W } });
    await s.query("DELETE FROM companies WHERE uuid = :W", { replacements: { W } });
    await s.close();
  }
});


/* The plan-expiry lifecycle on real SQL, and the read-only expiry report. */
test("DB: lifecycle moves, quarantine touches, notices, payment-record restore; expiry report is read-only", { skip }, async () => {
  const { Sequelize } = require(path.join(NM, "sequelize"));
  const s = new Sequelize(URL_, { logging: false, dialectModule: require(path.join(NM, "mysql2")) });
  const run = (sql, r) => s.query(sql, { replacements: r });
  const one = async (sql, r) => (await s.query(sql, { replacements: r, type: s.QueryTypes.SELECT }))[0];
  const C = "c0000000-0000-4000-8000-0000000000aa";
  const O = "c0000000-0000-4000-8000-0000000000bb"; // an old-model (not licensing) expired company
  try {
    for (const t of ["licensing_notices", "licensing_lifecycle_touches", "licensing_lifecycle_moves", "licensing_lifecycle", "licensing_payments", "licensing_orders", "licensing_invoices", "wallet_entries", "licensing_settings", "licensing_subscriptions", "company_audit_logs", "billings", "did_numbers", "company_licenses", "cards", "users", "companies", "plans"]) await run(`DELETE FROM ${t}`);
    await run("INSERT INTO plans (uuid, plan_name, cost, status) VALUES ('bp-std','Business phone Standard',:c,'A')", { c: JSON.stringify([{ type: "MONTHLY", original_price: 20 }]) });
    await run("INSERT INTO companies (uuid, name, db_name, plan_uuid, plan_duration, plan_expiration_date, plan_status, amount, licenses, country) VALUES (:C,'Lic','mcm_lic','bp-std',1,'2026-11-14','ACTIVE',0,1,'US'), (:O,'Old','mcm_old','bp-std',1,'2026-08-01','EXPIRED',0,2,'US')", { C, O });
    await run("INSERT INTO users (uuid, company_uuid, role, first_name, last_name, email, status) VALUES ('lu1',:C,'ADMIN','A','B','a@lic.test','ACTIVE'), ('ou1',:O,'ADMIN','O','B','o@old.test','ACTIVE'), ('ou2',:O,'AGENT','P','B','p@old.test','INACTIVE')", { C, O });
    await run("INSERT INTO cards (company_uuid, payment_method_id, last4, brand, exp_month, exp_year, is_primary) VALUES (:C, 'pm_card_visa', 4242, 'visa', 12, 2028, 1)", { C });
    await run("INSERT INTO company_licenses (uuid, user_uuid, company_uuid, plan_uuid) VALUES ('ll1','lu1',:C,'bp-std')", { C });
    await run("INSERT INTO did_numbers (uuid, company_uuid, did_number) VALUES ('d1',:C,'+15550001'), ('d2',:C,'+15550002'), ('d3',:O,'+15550003')", { C, O });
    await run("INSERT INTO licensing_subscriptions (company_uuid, cycle, renewal_date, state, main_plan_uuid) VALUES (:C,'MONTHLY','2026-11-14','active','bp-std')", { C });

    const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
    const { createSimulatedGateway } = require(path.join(LIB, "gateway.simulated.js"));
    const { createLicensingService } = require(path.join(LIB, "licensingService.js"));
    let today = "2026-11-14";
    const gw = createSimulatedGateway();
    gw.declineOrg(C);
    const svc = createLicensingService({ store: createSequelizeStore({ sequelize: s, groupsFor: async () => [] }), gateway: gw, clock: () => today, now: () => `${today}T12:00:00.000Z` });
    const day = async (d) => { today = d; await svc.runRenewals(d); return svc.runLifecycle(d); };
    await day("2026-11-14");
    assert.equal((await one("SELECT state FROM licensing_subscriptions WHERE company_uuid = :C", { C })).state, "hold");
    assert.equal((await one("SELECT plan_status FROM companies WHERE uuid = :C", { C })).plan_status, "ACTIVE");
    await day("2026-11-21");
    await day("2026-12-14");
    await day("2027-01-13");
    const st = await one("SELECT state FROM licensing_subscriptions WHERE company_uuid = :C", { C });
    assert.equal(st.state, "closed");
    assert.equal((await one("SELECT plan_status FROM companies WHERE uuid = :C", { C })).plan_status, "EXPIRED");
    assert.equal((await one("SELECT COUNT(*) n FROM licensing_lifecycle_touches WHERE company_uuid = :C AND action = 'quarantined'", { C })).n, 2);
    assert.equal((await one("SELECT COUNT(*) n FROM did_numbers WHERE company_uuid = :C AND deleted_at IS NULL", { C })).n, 2, "quarantined = still owned");
    assert.ok((await one("SELECT COUNT(*) n FROM licensing_lifecycle_moves WHERE company_uuid = :C", { C })).n >= 4);
    assert.ok((await one("SELECT COUNT(*) n FROM licensing_notices WHERE company_uuid = :C", { C })).n >= 3);
    assert.equal((await one("SELECT status FROM users WHERE uuid = 'lu1'")).status, "ACTIVE", "no user switched off individually");

    /* super-admin undo (closed -> suspended restores the quarantine), then the payment record restores */
    const sa = { orgId: null, personId: "sa", role: "super_admin", actorName: "SA" };
    assert.equal((await svc.lifecycleAdmin(sa, C, { undo: true })).ok, true);
    assert.equal((await one("SELECT state FROM licensing_subscriptions WHERE company_uuid = :C", { C })).state, "suspended");
    assert.equal((await one("SELECT COUNT(*) n FROM licensing_lifecycle_touches WHERE company_uuid = :C AND restored_at IS NULL AND restorable = 1", { C })).n, 0);
    await run("INSERT INTO licensing_payments (uuid, company_uuid, idempotency_key, kind, method, amount_cents, status) VALUES ('pp1', :C, :k, 'renewal', 'card', 2000, 'paid')", { C, k: `renewal:${C}:2026-11-14:99` });
    const r = await day("2027-01-14");
    assert.equal(r.find((x) => x.orgId === C).to, "active");
    const after = await one("SELECT state, DATE_FORMAT(renewal_date, '%Y-%m-%d') d FROM licensing_subscriptions WHERE company_uuid = :C", { C });
    assert.deepEqual([after.state, after.d], ["active", "2026-12-14"]);

    /* the report: counts only, nothing written */
    const before = await one("SELECT (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE') u, (SELECT COUNT(*) FROM did_numbers WHERE deleted_at IS NULL) d, (SELECT COUNT(*) FROM licensing_lifecycle_moves) m");
    const { report } = require(process.env.LICENSING_LIB ? path.join(LIB, "expiryReport.js") : path.join(__dirname, "..", "scripts", "expiry-report.js"));
    const rep = await report({ sequelize: s, today: "2026-10-28", service: svc, safeExpiry: "on" });
    assert.match(rep.text, /SAFE_EXPIRY: ON/);
    assert.equal(rep.totals.wouldDeactivate, 1, "the old planInactive would switch off Old's 1 active user");
    assert.equal(rep.totals.wouldRelease, 1, "the old releaseInactiveDID would release Old's 1 number");
    assert.equal(rep.totals.possiblyOff, 1, "1 INACTIVE user in an expired company");
    assert.ok(rep.text.includes(O) && !/o@old\.test|p@old\.test/.test(rep.text), "counts only, no names or e-mails");
    const after2 = await one("SELECT (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE') u, (SELECT COUNT(*) FROM did_numbers WHERE deleted_at IS NULL) d, (SELECT COUNT(*) FROM licensing_lifecycle_moves) m");
    assert.deepEqual(after2, before, "the report changed nothing");
  } finally {
    await s.close();
  }
});

/* Owner seats: the owner gets an existing FREE seat on the main plan; nothing
   is bought or added; other cases are only reported; idempotent. */
test("DB: backfill-owner-seats - report only writes nothing; apply assigns only a free main-plan seat; second run idle", { skip }, async () => {
  const { Sequelize } = require(path.join(NM, "sequelize"));
  const s = new Sequelize(URL_, { logging: false, dialectModule: require(path.join(NM, "mysql2")) });
  const run = (sql, r) => s.query(sql, { replacements: r });
  const one = async (sql, r) => (await s.query(sql, { replacements: r, type: s.QueryTypes.SELECT }))[0];
  const OS = require(process.env.LICENSING_LIB ? path.join(LIB, "backfillOwnerSeats.js") : path.join(__dirname, "..", "scripts", "backfill-owner-seats.js"));
  try {
    for (const t of ["licensing_subscriptions", "company_licenses", "users", "companies", "roles", "custom_roles"]) await run(`DELETE FROM ${t}`);
    await run("INSERT INTO roles (uuid, company_uuid, name) VALUES ('role-admin','PREDEFINED','ADMIN')");
    const cos = { A: "ca", B: "cb", C: "cc", D: "cd" };
    for (const [k, c] of Object.entries(cos)) {
      await run("INSERT INTO companies (uuid, name, plan_uuid, licenses) VALUES (:c, :n, 'main', 2)", { c, n: k });
      await run("INSERT INTO users (uuid, company_uuid, role, role_uuid, first_name, last_name, email, status) VALUES (:u, :c, 'ADMIN', 'role-admin', 'O', 'W', :e, 'ACTIVE')", { u: `owner-${k}`, c, e: `${k}@o.test` });
      await run("INSERT INTO licensing_subscriptions (company_uuid, cycle, renewal_date, state, main_plan_uuid) VALUES (:c,'MONTHLY','2026-11-14','active','main')", { c });
    }
    await run("INSERT INTO company_licenses (uuid, company_uuid, user_uuid, plan_uuid, seat_status) VALUES ('a-free', 'ca', NULL, 'main', 'unassigned'), ('a-other', 'ca', NULL, 'other', 'unassigned')");
    await run("INSERT INTO company_licenses (uuid, company_uuid, user_uuid, plan_uuid, seat_status) VALUES ('b-free', 'cb', NULL, 'other', 'unassigned')");
    await run("INSERT INTO company_licenses (uuid, company_uuid, user_uuid, plan_uuid, seat_status) VALUES ('c-held', 'cc', 'someone', 'main', 'assigned')");
    await run("INSERT INTO company_licenses (uuid, company_uuid, user_uuid, plan_uuid, seat_status) VALUES ('d-own', 'cd', 'owner-D', 'main', 'assigned'), ('d-free', 'cd', NULL, 'main', 'unassigned')");
    const quiet = () => {};
    const count = async () => (await one("SELECT COUNT(*) n, SUM(user_uuid IS NOT NULL) held FROM company_licenses")).n;
    const before = await count();
    const dry = await OS.run(s, false, quiet);
    assert.deepEqual([dry.assigned, dry.reported, dry.fine], [1, 2, 1]);
    assert.equal((await one("SELECT user_uuid FROM company_licenses WHERE uuid = 'a-free'")).user_uuid, null, "report only wrote nothing");
    const done = await OS.run(s, true, quiet);
    assert.equal(done.assigned, 1);
    const a = await one("SELECT user_uuid, seat_status FROM company_licenses WHERE uuid = 'a-free'");
    assert.deepEqual([a.user_uuid, a.seat_status], ["owner-A", "assigned"]);
    assert.equal((await one("SELECT user_uuid FROM company_licenses WHERE uuid = 'a-other'")).user_uuid, null, "the other-plan seat stays free");
    assert.equal((await one("SELECT user_uuid FROM company_licenses WHERE uuid = 'b-free'")).user_uuid, null, "B: only another plan free - reported, not written");
    assert.equal((await one("SELECT user_uuid FROM company_licenses WHERE uuid = 'd-free'")).user_uuid, null, "D: owner already seated - untouched");
    assert.equal(await count(), before, "no seat was added");
    const again = await OS.run(s, true, quiet);
    assert.deepEqual([again.assigned, again.fine], [0, 2], "idempotent");
    assert.equal(OS.decide({ owner: null, ownerHasSeat: false, mainPlan: "m", freeSeats: [] }).action, "report");
  } finally {
    await s.close();
  }
});

/* Collation: existing tables are utf8mb4_unicode_ci, the server default is
   utf8mb4_0900_ai_ci. Every licensing table must be unicode_ci and every
   cross-table comparison the kit (and its patches) makes must run. */
test("DB: collation - licensing tables are utf8mb4_unicode_ci and every cross-table query runs", { skip }, async () => {
  const { Sequelize } = require(path.join(NM, "sequelize"));
  const s = new Sequelize(URL_, { logging: false, dialectModule: require(path.join(NM, "mysql2")) });
  const T = s.QueryTypes.SELECT;
  try {
    const bad = await s.query(`SELECT TABLE_NAME t, TABLE_COLLATION c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
                               AND (TABLE_NAME LIKE 'licensing\\_%' OR TABLE_NAME IN ('license_plan_changes','wallet_entries')) AND TABLE_COLLATION <> 'utf8mb4_unicode_ci'`, { type: T });
    assert.deepEqual(bad, [], "every licensing table is utf8mb4_unicode_ci");
    const badCols = await s.query(`SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLLATION_NAME IS NOT NULL
                                   AND COLLATION_NAME <> 'utf8mb4_unicode_ci'`, { type: T });
    assert.deepEqual(badCols, [], "no string column in another collation (existing tables included)");
    /* the queries that failed: the report subselects, the patched renewPlanCron literal, the seat-features join */
    await s.query("SELECT c.uuid, (SELECT state FROM licensing_subscriptions ls WHERE ls.company_uuid = c.uuid) st, (SELECT MAX(p.created_at) FROM licensing_payments p WHERE p.company_uuid = c.uuid) lp FROM companies c", { type: T });
    await s.query("SELECT uuid FROM companies WHERE uuid NOT IN (SELECT company_uuid FROM licensing_subscriptions)", { type: T });
    await s.query("SELECT ac.entitlement_key FROM licensing_addon_assignments a JOIN addon_catalogue ac ON ac.addon_key = a.addon_key", { type: T });
    await s.query("SELECT l.uuid FROM company_licenses l JOIN license_plan_changes c ON c.license_uuid = l.uuid", { type: T });
    await s.query("SELECT n.kind FROM licensing_notices n JOIN companies c ON c.uuid = n.company_uuid", { type: T });
    await s.query("SELECT a.user_uuid FROM licensing_addon_assignments a JOIN users u ON u.uuid = a.user_uuid", { type: T });
  } finally {
    await s.close();
  }
});

/* 30 Oct 2026, items 5 and 7 on real SQL: the company's existing billings rows
   reach the snapshot (mirrors of licensing payments not twice), and listPlans
   carries the capability columns of the REAL plan records, parsed. */
test("DB: billings history in the snapshot (no mirror twice) + plan capability columns, with the real 695 plans", { skip }, async () => {
  const { Sequelize } = require(path.join(NM, "sequelize"));
  const s = new Sequelize(URL_, { logging: false, dialectModule: require(path.join(NM, "mysql2")) });
  const run = (sql, r) => s.query(sql, { replacements: r });
  const REAL = require("./fixtures/plans-695.json");
  const STD = REAL.find((p) => p.plan_name === "Business phone Standard").uuid;
  const PRO = REAL.find((p) => p.plan_name === "Business phone Pro").uuid;
  const C2 = "c0000000-0000-4000-8000-0000000000b5";
  try {
    for (const p of REAL) {
      await run(`INSERT INTO plans (uuid, plan_name, description, is_trial, trial_period, cost, sales_led, billing_model, product_line, tier, tier_rank, status, features, pricing_bullets,
                   free_calls, free_sms, free_storage, did_count, did_number_type, call_countries, credits, per_gb_price)
                 VALUES (:uuid, :name, :descr, 0, :tp, :cost, :sl, :bm, :pl, :tier, :rank, 'A', :features, :bullets, :fc, :fs, :st, :dc, :dnt, :cc, :cr, :gb)
                 ON DUPLICATE KEY UPDATE plan_name = VALUES(plan_name)`,
        { uuid: p.uuid, name: p.plan_name, descr: p.description, tp: p.trial_period || 0, cost: JSON.stringify(p.cost), sl: p.sales_led, bm: p.billing_model, pl: p.product_line, tier: p.tier, rank: p.tier_rank,
          features: JSON.stringify(p.features), bullets: JSON.stringify(p.pricing_bullets), fc: p.free_calls, fs: p.free_sms, st: p.free_storage, dc: p.did_count, dnt: JSON.stringify(p.did_number_type), cc: JSON.stringify(p.call_countries), cr: p.credits, gb: p.per_gb_price });
    }
    await run("INSERT IGNORE INTO roles (uuid, company_uuid, name) VALUES ('role-admin','PREDEFINED','ADMIN'), ('role-agent','PREDEFINED','AGENT')");
    await run("INSERT INTO companies (uuid, name, db_name, plan_uuid, plan_duration, plan_expiration_date, plan_status, amount, licenses, country) VALUES (:C2,'Bravo','mcm_bravo',:STD,1,'2026-11-14','ACTIVE',100.000,2,'US')", { C2, STD });
    await run(`INSERT INTO users (uuid, company_uuid, site_uuid, role, role_uuid, first_name, last_name, email, status, created_at) VALUES
      ('u2-own',:C2,NULL,'ADMIN','role-admin','Bea','Owner','bea@bravo.test','ACTIVE','2021-01-01'), ('u2-agt',:C2,NULL,'AGENT','role-agent','Al','Agent','al@bravo.test','ACTIVE','2021-01-02')`, { C2 });
    await run("INSERT INTO company_licenses (uuid, user_uuid, company_uuid) VALUES ('l2-own','u2-own',:C2), ('l2-agt','u2-agt',:C2)", { C2 });
    /* the real history, before licensing */
    await run(`INSERT INTO billings (uuid, bill_no, company_uuid, plan_uuid, type, mode, \`desc\`, amount, total_amount, tax_amount, total_license, start_date, renewal_date, paid_date, last_four_digit, status, created_at) VALUES
      ('b2-1','171100000001',:C2,:STD,'Plan Payment','Credit Card','Plan purchased',2.00,2.00,0,2,NULL,NULL,'2026-08-14','4242','Completed','2026-08-14 09:00:00'),
      ('b2-2','171100000002',:C2,:STD,'Plan Renew','Credit Card','Plan renewed',2.00,2.16,0.16,2,'2026-09-14','2026-10-14','2026-09-14','4242','Completed','2026-09-14 00:15:00'),
      ('b2-3','171100000003',:C2,'0','Account Refill','Credit Card','Fund top-up',100.00,100.00,0,1,NULL,NULL,'2026-09-20','4242','Completed','2026-09-20 10:00:00'),
      ('b2-4','171100000004',:C2,'0','DID Purchase','Wallet','DID purchased',2.50,2.50,0,1,NULL,NULL,'2026-09-21',NULL,'Completed','2026-09-21 10:00:00'),
      ('b2-5','171100000005',:C2,'0','Plan Payment','Credit Card',NULL,0,0,0,1,NULL,NULL,'2026-10-14',NULL,'Failed','2026-10-14 00:02:00'),
      ('b2-6','171100000006',:C2,'0','Balance Deduct','Account Balance','Call charges',0.40,0.40,0,1,NULL,NULL,NULL,NULL,'Completed','2026-10-15 10:00:00')`, { C2, STD });
    const backfill = require(process.env.LICENSING_LIB ? path.join(LIB, "backfill.js") : path.join(__dirname, "..", "scripts", "backfill.js"));
    const log = console.log; console.log = () => {};
    try { await backfill.run(s, true); } finally { console.log = log; }

    const { createSequelizeStore } = require(path.join(LIB, "store.sequelize.js"));
    const { createSimulatedGateway } = require(path.join(LIB, "gateway.simulated.js"));
    const { createLicensingService } = require(path.join(LIB, "licensingService.js"));
    const store = createSequelizeStore({ sequelize: s, groupsFor: async () => [] });
    const today = "2026-10-20";
    const svc = createLicensingService({ store, gateway: createSimulatedGateway(), clock: () => today, now: () => `${today}T12:00:00.000Z` });
    const owner = { orgId: C2, personId: "u2-own", role: "owner", actorName: "Bea" };
    const agent = { orgId: C2, personId: "u2-agt", role: "agent", actorName: "Al" };

    /* 7: listPlans returns the capability columns, JSON parsed */
    const plans = await store.listPlans();
    const std = plans.find((p) => p.uuid === STD);
    assert.ok(Array.isArray(std.pricing_bullets) && std.pricing_bullets.length === 6, "pricing_bullets parsed");
    assert.deepEqual(std.call_countries.map((c) => c.country_code_iso2).sort(), ["CA", "US"]);
    assert.deepEqual(std.did_number_type, ["Local"]);
    assert.equal(Number(std.free_calls), 999999999);
    let snap = (await svc.load(agent)).snapshot;
    const mine = snap.plans.find((p) => p.uuid === STD);
    assert.deepEqual([mine.cost, mine.price_free, "credits" in mine, mine.pricing_bullets.length], [[], false, false, 6]);

    /* 5: the history from billings, newest first, mapped */
    snap = (await svc.load(owner)).snapshot;
    assert.deepEqual(snap.orders.map((o) => o.id), ["ORD-171100000005", "ORD-171100000004", "ORD-171100000002", "ORD-171100000001"]);
    assert.deepEqual(snap.payments.map((p) => p.id), ["PAY-171100000005", "PAY-171100000004", "PAY-171100000003", "PAY-171100000002", "PAY-171100000001"]);
    const renew = snap.invoices.find((i) => i.id === "INV-171100000002");
    assert.deepEqual([renew.totalCents, renew.taxCents, renew.subtotalCents, renew.status, renew.paidAt, renew.period], [216, 16, 200, "paid", "2026-09-14", "2026-09-14 to 2026-10-14"]);
    assert.match(renew.at, /^2026-09-14T/);
    assert.equal(snap.orders.find((o) => o.id === "ORD-171100000002").summary.startsWith("Plan renewal · Business phone Standard"), true);

    /* a licensing purchase writes its own rows + a billings mirror; listed once */
    const up = await svc.changePersonPlan(owner, { seatId: "l2-agt", toPlanUuid: PRO, when: "now", idempotencyKey: key("db5") });
    assert.equal(up.ok, true, up.message);
    const mirrors = await s.query("SELECT b.uuid FROM billings b JOIN licensing_payments lp ON lp.uuid = b.charge_token WHERE b.company_uuid = :C2", { replacements: { C2 }, type: s.QueryTypes.SELECT });
    assert.equal(mirrors.length, 1, "the mirror is in billings");
    assert.equal((await store.listBillingRows(C2)).length, 6, "listBillingRows leaves the mirror out");
    snap = up.snapshot;
    assert.equal(snap.orders.length, 5);
    assert.equal(snap.payments.length, 6);
    assert.equal(snap.payments.filter((p) => p.amountCents === 3200).length, 1);
    assert.equal(snap.orders[0].source, "licensing");
  } finally {
    await s.close();
  }
});
