/* Runs the real CompanyOpsController (real joi + sequelize from NODE_PATH) against an in-memory stand-in
   for the models. node test_company_ops.cjs <controllers/Admin/CompanyOpsController.js> */
const path = require('path'); const Module = require('module');
const today = new Date(); const ymd = (d) => d.toISOString().slice(0, 10); const addDays = (n) => ymd(new Date(Date.now() + n * 864e5));
const db = { companies: {}, plans: {}, users: [], sessions: [], billings: [], audit: [] };
const pick = (o, a) => (a ? Object.fromEntries(a.map((k) => [k, o[k]])) : Object.assign({}, o));
const sequelize = {
  query: async (sql, opts = {}) => {
    if (/^create table/i.test(sql.trim())) return [[]];
    if (/^insert into admin_company_actions/i.test(sql.trim())) { const r = opts.replacements; db.audit.push({ id: db.audit.length + 1, company_uuid: r[0], action: r[1], admin_uuid: r[2], admin_email: r[3], reason: r[4], before_state: r[5], after_state: r[6], created_at: new Date() }); return [[]]; }
    if (/^select .* from admin_company_actions/i.test(sql.trim())) return [db.audit.filter((a) => a.company_uuid === opts.replacements[0]).slice().reverse()];
    throw new Error('unexpected sql ' + sql);
  },
  transaction: async () => ({ LOCK: { UPDATE: 'UPDATE' }, commit: async () => { db.committed = (db.committed || 0) + 1; }, rollback: async () => { db.rolledBack = (db.rolledBack || 0) + 1; } }),
};
const Company = { sequelize, findOne: async ({ where, attributes }) => db.companies[where.uuid] ? pick(db.companies[where.uuid], attributes) : null,
  update: async (vals, { where }) => { Object.assign(db.companies[where.uuid], vals); return [1]; } };
const Plan = { findOne: async ({ where, attributes }) => db.plans[where.uuid] ? pick(db.plans[where.uuid], attributes) : null };
const User = { findAll: async ({ where }) => db.users.filter((u) => u.company_uuid === where.company_uuid) };
const DeviceSecurity = { destroy: async ({ where }) => { const ids = where.user_uuid[Object.getOwnPropertySymbols(where.user_uuid)[0]]; const before = db.sessions.length; db.sessions = db.sessions.filter((s) => !ids.includes(s.user_uuid)); return before - db.sessions.length; } };
const Billing = { create: async (row) => { db.billings.push(row); return row; } };
let pricingFails = false;
const CommonHelper = { planPricing: async (uuid, seats, dur, type) => { if (pricingFails) throw new Error('no price'); return { plan_uuid: uuid, licenses: seats, plan_duration: dur, type, price: 45 }; } };
const stubs = { '../../models/Company': { default: Company }, '../../models/Plan': { default: Plan }, '../../models/User': { default: User }, '../../models/Billing': { default: Billing }, '../../models/DeviceSecurityModel': { default: DeviceSecurity }, '../../helpers/CommonHelper': { default: CommonHelper } };
const orig = Module._load; Module._load = function (r, p, ...rest) { return r in stubs ? stubs[r] : orig.call(this, r, p, ...rest); };
const { CompanyOpsController, rules } = require(path.resolve(process.argv[2]));
const ops = new CompanyOpsController();
const call = (m, body, params) => new Promise((resolve) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); return this; } }; ops[m]({ body, params, auth: { uuid: 'admin-1', email: 'boss@mcm.io' } }, res).catch((e) => resolve({ code: 'THREW', body: e.message })); });
let pass = 0, fail = 0; const t = (n, c) => { c ? pass++ : fail++; console.log((c ? '  PASS ' : '  FAIL ') + n); };
const C1 = '11111111-1111-4111-8111-111111111111', P1 = '22222222-2222-4222-8222-222222222222', P2 = '33333333-3333-4333-8333-333333333333', P3 = '44444444-4444-4444-8444-444444444444';
const reset = () => {
  db.companies = { [C1]: { uuid: C1, name: 'Acme', plan_uuid: P1, plan_status: 'ACTIVE', plan_start_date: addDays(-40), plan_expiration_date: addDays(20), plan_duration: 1, licenses: 3, amount: 10, is_trial: 'N' } };
  db.plans = { [P1]: { uuid: P1, plan_name: 'Business phone Pro', status: 'A', licenses: 50, features: { a: 1 } }, [P2]: { uuid: P2, plan_name: 'Sell Premium', status: 'A', licenses: 5, features: { b: 2 } }, [P3]: { uuid: P3, plan_name: 'Old', status: 'D', licenses: 0, features: {} } };
  db.users = [{ uuid: 'u1', company_uuid: C1, status: 'SUSPENDED' }, { uuid: 'u2', company_uuid: C1, status: 'ACTIVE' }];
  db.sessions = [{ user_uuid: 'u1' }, { user_uuid: 'u2' }, { user_uuid: 'other' }]; db.billings = []; db.audit = []; pricingFails = false;
};
(async () => {
  console.log('--- rules');
  t('extend a live plan counts from its current end', rules.ymd(rules.nextExpiry({ current: '2026-10-10', days: 30, today: '2026-09-28' })) === '2026-11-09');
  t('extend a lapsed plan counts from today', rules.ymd(rules.nextExpiry({ current: '2026-09-01', days: 30, today: '2026-09-28' })) === '2026-10-28');
  t('shorten counts from the current end', rules.ymd(rules.nextExpiry({ current: '2026-10-10', days: -15, today: '2026-09-28' })) === '2026-09-25');
  t('explicit date wins', rules.ymd(rules.nextExpiry({ current: '2026-10-10', date: '2027-01-31' })) === '2027-01-31');
  t('EXPIRED + future date -> ACTIVE', rules.statusAfterExpiry({ status: 'EXPIRED', expiry: rules.parseDay('2026-12-01'), today: '2026-09-28' }) === 'ACTIVE');
  t('ACTIVE + past date -> EXPIRED', rules.statusAfterExpiry({ status: 'ACTIVE', expiry: rules.parseDay('2026-09-01'), today: '2026-09-28' }) === 'EXPIRED');
  t('INACTIVE stays INACTIVE whatever the date', rules.statusAfterExpiry({ status: 'INACTIVE', expiry: rules.parseDay('2027-01-01'), today: '2026-09-28' }) === 'INACTIVE');
  t('SUSPENDED is stored as INACTIVE', rules.storedStatus('SUSPENDED') === 'INACTIVE' && rules.storedStatus('ACTIVE') === 'ACTIVE');
  console.log('--- status'); reset();
  let r = await call('status', { uuid: C1, status: 'SUSPENDED' }); t('suspend without a reason -> 422', r.code === 422);
  r = await call('status', { uuid: C1, status: 'SUSPENDED', reason: 'Unpaid invoice' });
  t('suspend -> stored INACTIVE, company sessions ended, other sessions kept', r.code === 200 && db.companies[C1].plan_status === 'INACTIVE' && r.body.data.sessions_ended === 2 && db.sessions.length === 1);
  t('users keep their own statuses', db.users[0].status === 'SUSPENDED' && db.users[1].status === 'ACTIVE');
  t('audited as status:SUSPENDED with admin and reason', db.audit.length === 1 && db.audit[0].action === 'status:SUSPENDED' && db.audit[0].admin_email === 'boss@mcm.io' && db.audit[0].reason === 'Unpaid invoice');
  r = await call('status', { uuid: C1, status: 'INACTIVE', reason: 'Closing' }); t('deactivate an already-off company -> 409', r.code === 409);
  r = await call('status', { uuid: C1, status: 'ACTIVE' }); t('reactivate -> ACTIVE', r.code === 200 && db.companies[C1].plan_status === 'ACTIVE');
  db.companies[C1].plan_expiration_date = addDays(-3); db.companies[C1].plan_status = 'EXPIRED';
  r = await call('status', { uuid: C1, status: 'ACTIVE' }); t('activate a lapsed plan -> 409 "extend first"', r.code === 409 && /Extend its validity/.test(r.body.message));
  r = await call('status', { uuid: '99999999-9999-4999-8999-999999999999', status: 'ACTIVE' }); t('unknown company -> 404', r.code === 404);
  console.log('--- plan'); reset();
  r = await call('plan', { uuid: C1, plan_uuid: P2, reason: 'Upgrade agreed' });
  t('change plan: plan, features and price snapshot move together; seats kept', r.code === 200 && db.companies[C1].plan_uuid === P2 && db.companies[C1].plan_features.b === 2 && db.companies[C1].purchase_plan_detail.plan_uuid === P2 && db.companies[C1].licenses === 3);
  t('change plan leaves expiry, status and wallet alone', db.companies[C1].plan_expiration_date === addDays(20) && db.companies[C1].plan_status === 'ACTIVE' && db.companies[C1].amount === 10);
  r = await call('plan', { uuid: C1, plan_uuid: P2, licenses: 9, reason: 'More seats' }); t('seats above the plan ceiling -> 422', r.code === 422 && /up to 5 seats/.test(r.body.message));
  r = await call('plan', { uuid: C1, plan_uuid: P3, reason: 'x y z' }); t('inactive plan -> 422', r.code === 422);
  r = await call('plan', { uuid: C1, plan_uuid: P2, reason: 'again' }); t('same plan and seats -> 409', r.code === 409);
  pricingFails = true; const beforeFail = JSON.stringify(db.companies[C1]);
  r = await call('plan', { uuid: C1, plan_uuid: P1, reason: 'Back to Pro' }); t('price not computable -> 422 and nothing written', r.code === 422 && JSON.stringify(db.companies[C1]) === beforeFail);
  console.log('--- validity'); reset();
  r = await call('validity', { uuid: C1, days: 30, reason: 'Goodwill' }); t('+30 days from the current end', r.code === 200 && db.companies[C1].plan_expiration_date === addDays(50));
  r = await call('validity', { uuid: C1, days: 0, reason: 'noop' }); t('0 days -> 422', r.code === 422);
  r = await call('validity', { uuid: C1, days: 5, expiration_date: '2027-01-01', reason: 'both' }); t('days and date together -> 422', r.code === 422);
  r = await call('validity', { uuid: C1, expiration_date: addDays(-60), reason: 'before start' }); t('before the plan started -> 422', r.code === 422);
  db.companies[C1].plan_status = 'EXPIRED'; db.companies[C1].plan_expiration_date = addDays(-2);
  r = await call('validity', { uuid: C1, days: 14, reason: 'Renewal pending' }); t('extending a lapsed plan reactivates it, 14 days from today', r.code === 200 && db.companies[C1].plan_status === 'ACTIVE' && db.companies[C1].plan_expiration_date === addDays(14));
  r = await call('validity', { uuid: C1, expiration_date: addDays(-1), reason: 'End now' }); t('setting a past date expires an active plan', r.code === 200 && db.companies[C1].plan_status === 'EXPIRED');
  console.log('--- funds'); reset();
  r = await call('funds', { uuid: C1, direction: 'add', amount: 25.5, reason: 'Goodwill credit', reference: 'T-1' });
  t('add: balance up, one ledger row TOPUP/Cash with the new balance', r.code === 200 && db.companies[C1].amount === 35.5 && db.billings.length === 1 && db.billings[0].type === 'TOPUP' && db.billings[0].mode === 'Cash' && db.billings[0].amount === 25.5 && db.billings[0].total_amount === 35.5 && !('balance' in db.billings[0]));
  r = await call('funds', { uuid: C1, direction: 'deduct', amount: 5, reason: 'Correction' });
  t('deduct: Balance Deduct / Account Balance, positive amount', r.code === 200 && db.companies[C1].amount === 30.5 && db.billings[1].type === 'Balance Deduct' && db.billings[1].mode === 'Account Balance' && db.billings[1].amount === 5);
  r = await call('funds', { uuid: C1, direction: 'deduct', amount: 1000, reason: 'Too much' }); t('deduct below zero -> 422, rolled back, nothing written', r.code === 422 && db.companies[C1].amount === 30.5 && db.billings.length === 2 && db.rolledBack >= 1);
  r = await call('funds', { uuid: C1, direction: 'add', amount: -3, reason: 'neg' }); t('negative amount -> 422', r.code === 422);
  r = await call('funds', { uuid: C1, direction: 'add', amount: 5 }); t('no reason -> 422', r.code === 422);
  console.log('--- history');
  r = await call('history', {}, { uuid: C1 }); t('history lists the actions newest first with parsed states', r.code === 200 && r.body.data.length === 2 && r.body.data[0].action === 'funds:deduct' && typeof r.body.data[0].after_state === 'object');
  r = await call('history', {}, { uuid: 'nope' }); t('bad uuid -> 422', r.code === 422);
  console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
