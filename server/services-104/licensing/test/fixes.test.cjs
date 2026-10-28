"use strict";
/* One test (or more) per fix from docs/LICENSING-DB-ASSUMPTIONS-VERIFIED.md:
   A companies write-back, B old billing routes guarded, C atomic wallet patch,
   D owner/role resolution, E trial_period, F sites columns, G primary card only,
   H override price 0, I tax on a real gateway. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { makeWorld, key, RENEWAL, LIB, PLANS, OVERRIDES, cronWouldExpire, authLogsOut } = require("./world.cjs");
const KIT = path.join(__dirname, "..");
const SOURCE_DIST = process.env.LICENSING_SOURCE_DIST || "/var/www/prod/default-api/dist";
const company = (w) => w.org().company;

/* ---------------------------------------------------------------- A */

test("A: a company renewed by the kit is never seen as expired by the live cron, and stays signed in", async () => {
  const w = makeWorld();
  w.setToday(RENEWAL);
  await w.svc.runRenewals(RENEWAL);
  const c = company(w);
  assert.equal(c.plan_expiration_date, "2026-12-14");
  assert.equal(c.plan_status, "ACTIVE");
  for (const d of ["2026-11-15", "2026-12-01", "2026-12-14"]) assert.equal(cronWouldExpire(c, d), false, d);
  assert.equal(cronWouldExpire(c, "2026-12-15"), true, "unpaid after the next renewal it does expire, as today");
  assert.equal(authLogsOut(c), false);
  assert.deepEqual([c.plan_uuid, c.plan_duration, c.licenses, c.is_trial], ["bp-std", 1, 4, "N"]);
});

test("A: every subscription change writes companies (seats, own plan, cycle, cancel, sign-up, trial convert)", async () => {
  const w = makeWorld();
  await w.svc.buySeats(w.owner, { planUuid: "bp-pro", qty: 2, idempotencyKey: key() });
  assert.equal(company(w).licenses, 6, "licenses = bought non-revoked seats (the dialplan's call cap)");
  await w.svc.revokeSeat(w.owner, "s-rita");
  assert.equal(company(w).licenses, 6, "a taken-back seat is still bought");
  await w.svc.changeOwnPlan(w.owner, { toPlanUuid: "bp-pro", when: "now", cycle: "MONTHLY", idempotencyKey: key() });
  assert.equal(company(w).plan_uuid, "bp-pro");
  await w.svc.changeOwnPlan(w.owner, { toPlanUuid: "bp-pro", when: "renewal", cycle: "YEARLY", idempotencyKey: key() });
  w.setToday(RENEWAL);
  await w.svc.runRenewals(RENEWAL);
  assert.deepEqual([company(w).plan_duration, company(w).plan_expiration_date], [12, "2027-11-14"]);
  await w.svc.cancelSubscription(w.owner, true);
  w.setToday("2027-11-14");
  await w.svc.runRenewals("2027-11-14");
  assert.equal(company(w).plan_status, "EXPIRED", "a cancelled subscription is an expired plan");

  const t = makeWorld();
  t.org().subscription = null; t.org().seats = [];
  await t.svc.signUp(t.owner, { planUuid: "sell-ess", cycle: "MONTHLY", seats: 3, trial: true, idempotencyKey: key() });
  assert.deepEqual([company(t).is_trial, company(t).plan_expiration_date, company(t).plan_status, company(t).licenses, company(t).plan_uuid], ["Y", "2026-10-28", "ACTIVE", 3, "sell-ess"]);
  assert.equal(cronWouldExpire(company(t), "2026-10-28"), false);
  t.setToday("2026-10-28");
  await t.svc.runRenewals("2026-10-28");
  assert.deepEqual([company(t).is_trial, company(t).plan_expiration_date], ["N", "2026-11-28"]);
});

test("A: hold_grace_days = 0 signs out at once (EXPIRED); a set grace keeps ACTIVE; INACTIVE is never overwritten", async () => {
  const w = makeWorld();
  w.org().settings = { holdGraceDays: 0 };
  w.gateway.declineOrg("org-acme");
  w.setToday(RENEWAL);
  await w.svc.runRenewals(RENEWAL);
  assert.equal(company(w).plan_status, "EXPIRED");
  const g = makeWorld();
  g.org().settings = { holdGraceDays: 7 };
  g.gateway.declineOrg("org-acme");
  g.setToday(RENEWAL);
  await g.svc.runRenewals(RENEWAL);
  assert.deepEqual([company(g).plan_status, company(g).plan_expiration_date], ["ACTIVE", "2026-11-21"]);
  const i = makeWorld({ org: { company: { plan_status: "INACTIVE" } } });
  await i.svc.buySeats(i.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(company(i).plan_status, "INACTIVE");
  assert.equal(company(i).licenses, 5);
});

/* ---------------------------------------------------------------- B */

test("B: the billing guard refuses a licensing company (409) and passes every other one", async () => {
  const { createBillingGuard, MESSAGE } = require(path.join(LIB, "billingGuard.js"));
  const call = async (guard, company) => {
    let nexted = false; const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await guard({ auth: { company_uuid: company } }, res, () => { nexted = true; });
    return { nexted, res };
  };
  const g = createBillingGuard({ isLicensed: async (c) => c === "lic" });
  const a = await call(g, "lic");
  assert.deepEqual([a.nexted, a.res.code, a.res.body.message], [false, 409, MESSAGE]);
  assert.equal(MESSAGE, "Billing for this company is managed in Licensing.");
  assert.equal((await call(g, "other")).nexted, true);
  const noTable = createBillingGuard({ isLicensed: async () => { throw Object.assign(new Error("x"), { original: { code: "ER_NO_SUCH_TABLE" } }); } });
  assert.equal((await call(noTable, "x")).nexted, true, "before the migration nobody is on Licensing");
  const broken = createBillingGuard({ isLicensed: async () => { throw new Error("db down"); } });
  assert.equal((await call(broken, "x")).res.code, 503, "cannot tell -> do not take money");
});

function scratchDist(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lic-dist-"));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(SOURCE_DIST, f), path.join(dir, f));
  }
  return dir;
}
const haveSource = fs.existsSync(path.join(SOURCE_DIST, "routers/paymentRoute.js"));

test("B: patch_dist puts the guard right after AuthMiddleware on exactly the 8 old billing routes (incl. add-member)", { skip: !haveSource && "no source dist" }, () => {
  const dir = scratchDist(["app.js", "controllers/CronController.js", "routers/paymentRoute.js", "routers/userRoute.js", "routers/companyAddonRoute.js",
    "middlewares/AuthMiddleware.js", "middlewares/AdminMiddleware.js", "services/RoleResolverService.js", "services/AdminScopeService.js", "config/database.js"]);
  try {
    const check = execFileSync("python3", [path.join(KIT, "patch_dist.py"), dir, "--check"]).toString();
    assert.match(check, /would patch \(3 billing route guards\) routers\/paymentRoute\.js/);
    assert.match(check, /would patch \(3 billing route guards\) routers\/userRoute\.js/);
    assert.match(check, /would patch \(2 billing route guards\) routers\/companyAddonRoute\.js/);
    execFileSync("python3", [path.join(KIT, "patch_dist.py"), dir]);
    const G = 'AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing';
    const pay = fs.readFileSync(path.join(dir, "routers/paymentRoute.js"), "utf8");
    for (const r of ["`/plan-renew`", '"/charge"', '"/upgrade-trial-plan"']) assert.ok(pay.includes(`PaymentRoute.post(${r}, ${G}`), r);
    assert.ok(!/add-fundV2", AuthMiddleware_1\.default, require\("\.\.\/helpers\/licensing/.test(pay), "add funds untouched");
    const user = fs.readFileSync(path.join(dir, "routers/userRoute.js"), "utf8");
    for (const r of ['"/buy-license"', '"/revoke-license"', '"/add-member"']) assert.ok(user.includes(`userRoute.post(${r}, ${G}`), r);
    assert.ok(!user.includes(`"/licenses", ${G}`), "read routes untouched");
    const add = fs.readFileSync(path.join(dir, "routers/companyAddonRoute.js"), "utf8");
    for (const r of ['"/buy"', '"/cancel"']) assert.ok(add.includes(`companyAddonRoute.post(${r}, ${G}`), r);
    assert.ok(!add.includes(`"/quote", ${G}`));
    for (const f of ["routers/paymentRoute.js", "routers/userRoute.js", "routers/companyAddonRoute.js"]) execFileSync("node", ["--check", path.join(dir, f)]);
    assert.match(execFileSync("python3", [path.join(KIT, "patch_dist.py"), dir, "--check"]).toString(), /nothing to do/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/* ---------------------------------------------------------------- C */

test("C: patch_wallet_atomic (optional) replaces the absolute and read-then-write wallet writes", { skip: !haveSource && "no source dist" }, () => {
  const dir = scratchDist(["controllers/Stripe/PaymentController.js", "controllers/DID/DidwwController.js", "controllers/DID/DidwwControllerOwn.js"]);
  try {
    execFileSync("python3", [path.join(KIT, "patch_wallet_atomic.py"), dir]);
    const pc = fs.readFileSync(path.join(dir, "controllers/Stripe/PaymentController.js"), "utf8");
    assert.ok(!pc.includes("company.amount = updatedWalletAmount;"), "no absolute set");
    assert.ok(!pc.includes("yield company.update({ amount: totalAmount });"), "no read-then-write");
    assert.equal((pc.match(/yield company\.increment\(\{ amount: Number\(amount\) \|\| 0 \}\);/g) || []).length, 2);
    for (const f of ["DidwwController.js", "DidwwControllerOwn.js"]) {
      const d = fs.readFileSync(path.join(dir, "controllers/DID", f), "utf8");
      assert.ok(!/companyAmount\.amount\) !== null && _[a-z0-9]+ !== void 0 \? _[a-z0-9]+ : 0\) \+ addCost/.test(d), f);
      assert.ok(d.includes("Company_1.default.increment({ amount: addCost }"), f);
    }
    for (const f of ["controllers/Stripe/PaymentController.js", "controllers/DID/DidwwController.js", "controllers/DID/DidwwControllerOwn.js"]) execFileSync("node", ["--check", path.join(dir, f)]);
    assert.match(execFileSync("python3", [path.join(KIT, "patch_wallet_atomic.py"), dir, "--check"]).toString(), /nothing to do/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("C: the apply script includes the wallet patch only with --also-wallet-atomic", () => {
  const sh = fs.readFileSync(path.join(KIT, "apply-licensing.sh"), "utf8");
  assert.match(sh, /--also-wallet-atomic\) WALLET=1/);
  assert.match(sh, /APPLY=0; WALLET=0/);
  assert.match(sh, /if \[ \$WALLET = 1 \] && grep -q 'would' "\$WORK\/wallet\.check"/);
});

/* ---------------------------------------------------------------- D */

test("D: roles resolve like RoleResolverService; a custom role named ADMIN is never the owner", () => {
  const { resolveSystemRole } = require(path.join(LIB, "store.sequelize.js"));
  assert.equal(resolveSystemRole({ role: "ADMIN" }), "ADMIN", "plain owner row");
  assert.equal(resolveSystemRole({ role: "ADMIN", custom_role_uuid: "c1", custom_parent_name: "AGENT" }), "AGENT", "custom role wins over text");
  assert.equal(resolveSystemRole({ role: "ADMIN", custom_role_uuid: "c1", custom_parent_name: null }), null, "dead custom role: text NOT trusted");
  assert.equal(resolveSystemRole({ role: "AGENT", role_uuid: "r1", role_uuid_name: "Sub_Admin" }), "SUB-ADMIN", "role_uuid wins, normalised");
  assert.equal(resolveSystemRole({ role: "r-mgr", role_text_role_name: "MANAGER" }), "MANAGER", "uuid in the text column");
  assert.equal(resolveSystemRole({ role: "Custom Sub-Admin" }), null);
});

/* ---------------------------------------------------------------- E */

test("E: trials follow plans.trial_period (days and whether one exists), not is_trial; card rule", async () => {
  const plans = PLANS.map((p) => (p.uuid === "ai-chat" ? Object.assign({}, p, { is_trial: 1, trial_period: 0 }) : p.uuid === "bp-pro" ? Object.assign({}, p, { trial_period: 30, trial_requires_card: "N" }) : p));
  const w = makeWorld({ plans });
  w.org().subscription = null; w.org().seats = [];
  assert.equal((await w.svc.signUp(w.owner, { planUuid: "ai-chat", cycle: "MONTHLY", seats: 1, trial: true, idempotencyKey: key() })).code, "invalid", "is_trial=1 but trial_period 0: no trial");
  const r = await w.svc.signUp(w.owner, { planUuid: "bp-pro", cycle: "MONTHLY", seats: 1, trial: true, idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.snapshot.subscription.trial.end, "2026-11-13", "30 days from the plan");
  assert.ok(r.snapshot.settings.trialPlanUuids.includes("bp-pro") && !r.snapshot.settings.trialPlanUuids.includes("ai-chat"));
  const n = makeWorld({ org: { cards: [] } });
  n.org().subscription = null; n.org().seats = [];
  assert.match((await n.svc.signUp(n.owner, { planUuid: "bp-std", cycle: "MONTHLY", seats: 1, trial: true, idempotencyKey: key() })).message, /needs a card/);
  const m = makeWorld({ plans, org: { cards: [] } });
  m.org().subscription = null; m.org().seats = [];
  assert.equal((await m.svc.signUp(m.owner, { planUuid: "bp-pro", cycle: "MONTHLY", seats: 1, trial: true, idempotencyKey: key() })).ok, true, "trial_requires_card N");
});

/* ---------------------------------------------------------------- F */

test("F: a new location carries city, country and postal code (NOT NULL on sites), with defaults", async () => {
  const w = makeWorld();
  await w.svc.createLocation(w.owner, { name: "Denver", address: "1 Main", region: "CO", timezone: "America/Denver", adminPersonId: null });
  const d = w.org().locations.find((l) => l.name === "Denver");
  assert.deepEqual([d.city, d.country, d.postalCode], ["Unknown", "US", ""]);
  await w.svc.createLocation(w.owner, { name: "Seattle", address: "2 Pike", city: "Seattle", country: "US", postalCode: "98101", region: "WA", timezone: "America/Los_Angeles", adminPersonId: null });
  const s = w.org().locations.find((l) => l.name === "Seattle");
  assert.deepEqual([s.city, s.postalCode], ["Seattle", "98101"]);
});

/* ---------------------------------------------------------------- G */

test("G: only the primary card is charged - no fallback to another card", async () => {
  const w = makeWorld({ org: { cards: [{ id: "pm_other", brand: "visa", last4: "0007", expires: "01/29", primary: false }] } });
  w.org().settings = { pay: { seat: "card" } };
  const r = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(r.code, "declined");
  assert.equal(w.gateway.calls.length, 0);
});

/* ---------------------------------------------------------------- H */

test("H: an ADD_ON override price of 0 is not sold free - the catalogue price is charged", async () => {
  const w = makeWorld({ overrides: OVERRIDES.concat([{ addonUuid: "a-copilot", planUuid: "bp-std", state: "ADD_ON", overridePriceCents: 0 }]) });
  const before = w.org().walletCents;
  const r = await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 1, idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(before - w.org().walletCents, 1500);
  const inc = makeWorld({ overrides: OVERRIDES.concat([{ addonUuid: "a-copilot", planUuid: "bp-std", state: "INCLUDED", overridePriceCents: null }]) });
  assert.match((await inc.svc.buyAddon(inc.owner, { addonId: "ai_copilot", qty: 1, idempotencyKey: key() })).message, /included/);
});

/* ---------------------------------------------------------------- I */

test("I: on a real gateway tax comes from the tax provider (Stripe Tax), never the rate; no tax -> no charge", async () => {
  const { createSimulatedGateway } = require(path.join(LIB, "gateway.simulated.js"));
  const real = Object.assign(createSimulatedGateway(), { simulated: false, name: "fake-real" });
  const asked = [];
  const w = makeWorld({ gateway: real, taxProvider: async (org, sub, ref) => { asked.push([org, sub, ref]); return { taxCents: Math.round(sub * 0.1), calculationId: "taxcalc_1" }; } });
  w.org().settings = { taxRate: 0.5, pay: { seat: "card" } };
  const r = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(asked[0], ["org-acme", 2000, "seats"]);
  assert.equal(real.calls[0].amountCents, 2200, "subtotal + provider tax; settings.taxRate 0.5 ignored");
  const broken = makeWorld({ gateway: Object.assign(createSimulatedGateway(), { simulated: false }), taxProvider: async () => { throw Object.assign(new Error("Tax could not be calculated."), { licensingCode: "error" }); } });
  const b = await broken.svc.buySeats(broken.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(b.code, "error");
  assert.equal(broken.org().seats.length, 4);
  assert.equal(broken.org().payments.length, 0);
  const sim = makeWorld();
  sim.org().settings = { taxRate: 0.1 };
  await sim.svc.buySeats(sim.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(sim.org().payments[0].amountCents, 2200, "simulated gateway: settings.taxRate");
});

test("real gateway: Renew now pays a DUE renewal and refuses an early one", async () => {
  const { createSimulatedGateway } = require(path.join(LIB, "gateway.simulated.js"));
  const real = Object.assign(createSimulatedGateway(), { simulated: false });
  const w = makeWorld({ gateway: real, taxProvider: async () => ({ taxCents: 0 }) });
  assert.equal((await w.svc.simulateRenewal(w.owner)).code, "blocked");
  w.setToday("2026-11-15");
  const r = await w.svc.simulateRenewal(w.owner);
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().subscription.renewal, "2026-12-14");
});


/* --------------------------------------------- owner decision 1: 3-day hold */

test("hold: a declined renewal = 3-day HOLD by default; nobody signed out; retried each run; then suspended + EXPIRED", async () => {
  const w = makeWorld();
  w.gateway.declineOrg("org-acme");
  w.setToday(RENEWAL);
  const r1 = await w.svc.runRenewals(RENEWAL);
  assert.equal(r1[0].held, true);
  assert.match(r1[0].message, /on hold until 2026-11-17/);
  assert.equal((await w.svc.load(w.owner)).snapshot.org.state, "hold");
  const c = company(w);
  assert.deepEqual([c.plan_status, c.plan_expiration_date], ["ACTIVE", "2026-11-17"]);
  for (const d of ["2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17"]) {
    assert.equal(cronWouldExpire(company(w), d), false, `not expired by the live cron on ${d}`);
    assert.equal(authLogsOut(company(w)), false);
  }
  w.setToday("2026-11-16");
  await w.svc.runRenewals("2026-11-16");
  assert.equal(w.org().subscription.renewalAttempts, 2, "retried");
  assert.equal(w.gateway.calls.filter((x) => x.op === "charge").length, 2, "one charge attempt per run, new key each");
  w.setToday("2026-11-18");
  const r3 = await w.svc.runRenewals("2026-11-18");
  assert.equal(r3[0].suspended, true);
  assert.equal(w.org().subscription.state, "suspended");
  assert.equal(company(w).plan_status, "EXPIRED", "after the grace: expired, as the doc requires");
  assert.equal(cronWouldExpire({ plan_status: "ACTIVE", plan_expiration_date: "2026-11-17" }, "2026-11-18"), true, "the live cron agrees on the same day");
  assert.equal(w.gateway.calls.filter((x) => x.op === "charge").length, 2, "no charge after the grace");
});

test("hold: paying within the grace (Renew now / next run) makes the account active again", async () => {
  const w = makeWorld();
  w.gateway.declineOrg("org-acme");
  w.setToday(RENEWAL);
  await w.svc.runRenewals(RENEWAL);
  w.gateway.declineOrg("org-acme", false);
  w.setToday("2026-11-16");
  const r = await w.svc.runRenewals("2026-11-16");
  assert.equal(r[0].ok, true, r[0].message);
  assert.deepEqual([w.org().subscription.state, w.org().subscription.renewal, company(w).plan_status, company(w).plan_expiration_date], ["active", "2026-12-14", "ACTIVE", "2026-12-14"]);
});

test("hold_grace_days is an editable per-org setting with default 3", async () => {
  const { DEFAULT_SETTINGS } = require(path.join(LIB, "licensingService.js"));
  assert.equal(DEFAULT_SETTINGS.holdGraceDays, 3);
  const sql = fs.readFileSync(path.join(KIT, "migrations/001_licensing.sql"), "utf8");
  assert.match(sql, /hold_grace_days\s+INT\s+NOT NULL DEFAULT 3/);
});
