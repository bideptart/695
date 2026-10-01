/* Creates the Support (CX) and Sell plans through default-api's own admin
   handler - PlansController.upsert - so the validation, the price checks, the
   rung check and the default role permissions are exactly what the super-admin
   "Add plan" button does. Nothing is written with a hand-rolled INSERT.

   Run from the API directory with its environment loaded (apply.sh does this):
     node create.cjs <dir-with-json> --check    read-only preflight
     node create.cjs <dir-with-json> --apply    create, then verify

   Existing companies are untouched: every plan that already exists, and every
   role permission row that already exists, is fingerprinted before and must be
   byte-identical after. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = process.argv[2];
const APPLY = process.argv.includes('--apply');
const FILES = [
  'support-essentials.json', 'support-advanced.json', 'support-premium.json',
  'sell-essentials.json', 'sell-advanced.json', 'sell-premium.json',
];
const API = process.cwd();
/* Loaded when the run starts, not at require time, so the self-test below runs
   anywhere. */
let Plan;
let RoleFeature;

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

/* The record files carry countries the way GET /plan/list returns them - full
   objects. The admin handler takes what the portal's drawer sends: prefixes,
   which it resolves itself (getCountryDetail). Sending objects fails Joi on
   did_countries and would throw inside getCountryDetail on the other three. */
const COUNTRY_FIELDS = ['call_countries', 'sms_countries', 'did_countries', 'fax_countries'];
const asPayload = (data) => {
  const body = JSON.parse(JSON.stringify(data));
  for (const k of COUNTRY_FIELDS) {
    if (!Array.isArray(body[k])) continue;
    body[k] = [...new Set(body[k].map((c) => (c && typeof c === 'object' ? String(c.country_prefix) : String(c))))];
  }
  return body;
};
const iso2Set = (list) => [...new Set((list || []).map((c) => c && (c.country_code_iso2 || c.alpha2code)).filter(Boolean))].sort().join(',');
const fingerprint = async () => {
  const plans = await Plan.findAll({ raw: true, order: [['uuid', 'ASC']] });
  const roles = await RoleFeature.findAll({ raw: true, attributes: ['plan_uuid', 'role_uuid', 'permission', 'description'], order: [['plan_uuid', 'ASC'], ['role_uuid', 'ASC']] });
  return {
    plans: plans.length,
    planHash: md5(JSON.stringify(plans)),
    roleRows: roles.length,
    roleHash: md5(JSON.stringify(roles)),
    byUuid: new Map(plans.map((p) => [p.uuid, md5(JSON.stringify(p))])),
    roleByKey: new Map(roles.map((r) => [`${r.plan_uuid}|${r.role_uuid}`, md5(JSON.stringify(r))])),
  };
};

const controller = () => {
  const mod = require(path.join(API, 'dist/controllers/Admin/PlansController.js'));
  const c = mod.default || mod;
  return typeof c.upsert === 'function' ? c : new c();
};

/* BaseController.sendSuccess answers { success, data: { message, result } } -
   the plan is data.result, a Sequelize instance here because res.json is ours.
   The first run read data.uuid, found nothing, and stopped after one plan. */
const createdUuid = (payload) => {
  const result = payload && payload.data && payload.data.result;
  if (!result) return null;
  return result.uuid || (result.dataValues && result.dataValues.uuid) || (typeof result.get === 'function' && result.get('uuid')) || null;
};
if (process.env.CREATE_SELFTEST) {
  const inst = { dataValues: { uuid: 'u-2' }, get: (k) => (k === 'uuid' ? 'u-3' : undefined) };
  const cases = [
    [{ success: true, data: { message: 'Plan created successfully', result: { uuid: 'u-1' } } }, 'u-1'],
    [{ success: true, data: { message: 'x', result: { dataValues: { uuid: 'u-2' } } } }, 'u-2'],
    [{ success: true, data: { message: 'x', result: { get: inst.get } } }, 'u-3'],
    [{ success: true, data: { message: 'x' } }, null],
    [{ success: true, data: { uuid: 'wrong-place' } }, null],
  ];
  const bad = cases.filter(([p, want]) => createdUuid(p) !== want);
  console.log(bad.length ? `selftest FAILED ${JSON.stringify(bad)}` : `selftest: ${cases.length} response shapes read correctly`);
  process.exit(bad.length ? 1 : 0);
}

const call = (ctl, body) => new Promise((resolve) => {
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(payload) { resolve({ code: this.statusCode, payload }); return this; },
    send(payload) { resolve({ code: this.statusCode, payload }); return this; },
  };
  Promise.resolve(ctl.upsert({ body, headers: {}, query: {}, params: {} }, res)).catch((e) => resolve({ code: 500, payload: { message: String(e && e.message || e) } }));
});

(async () => {
  Plan = require(path.join(API, 'dist/models/Plan')).default;
  RoleFeature = require(path.join(API, 'dist/models/RoleFeature')).default;
  let failed = false;
  const records = FILES.map((f) => ({ f, data: JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) }));
  const before = await fingerprint();
  console.log(`   before: ${before.plans} plans (${before.planHash}), ${before.roleRows} role permission rows (${before.roleHash})`);

  const todo = [];
  for (const { f, data } of records) {
    const same = await Plan.findOne({ where: { plan_name: data.plan_name }, raw: true });
    if (same) { console.log(`   ${data.plan_name}: already exists (${same.uuid}), skipped`); continue; }
    const clash = Number(data.show_on_pricing || 0) === 1 && (data.status || 'A') === 'A'
      ? await Plan.findOne({ where: { product_line: data.product_line, tier_rank: Number(data.tier_rank || 0), status: 'A', show_on_pricing: 1 }, raw: true })
      : null;
    if (clash) { console.log(`   STOP ${data.plan_name}: "${clash.plan_name}" already holds rung ${data.tier_rank} of ${data.product_line}`); failed = true; continue; }
    console.log(`   ${data.plan_name}: to create - ${data.product_line} rung ${data.tier_rank}, $${(data.cost.find((c) => c.type === 'MONTHLY') || {}).original_price}/seat, min ${data.min_seats}, sales_led ${data.sales_led}, trial ${data.is_trial ? data.trial_period + 'd' : 'none'}`);
    todo.push({ f, data });
  }
  if (failed) { console.log('== STOP: nothing written'); process.exit(1); }

  const ctl = controller();
  if (!APPLY) {
    /* The same handler, with its only two writes replaced in this process by a
       stop: validation, the price checks, the name and rung checks and the
       country lookup all run for real, and nothing reaches the database. */
    const DRY = 'DRY_RUN_STOP';
    let captured = null;
    const realCreate = Plan.create, realBulk = RoleFeature.bulkCreate;
    Plan.create = async (d) => { captured = d; throw new Error(DRY); };
    RoleFeature.bulkCreate = async () => { throw new Error(DRY); };
    for (const { data } of todo) {
      captured = null;
      const r = await call(ctl, asPayload(data));
      const reached = r.payload && String(r.payload.message || '').includes(DRY);
      if (!reached) { console.log(`   ${data.plan_name}: REFUSED by the handler - ${JSON.stringify(r.payload).slice(0, 300)}`); failed = true; continue; }
      const bad = COUNTRY_FIELDS.filter((k) => iso2Set(captured[k]) !== iso2Set(data[k]));
      if (bad.length) { failed = true; for (const k of bad) console.log(`   ${data.plan_name}: ${k} would resolve to [${iso2Set(captured[k])}], the file says [${iso2Set(data[k])}]`); continue; }
      console.log(`   ${data.plan_name}: passes the handler's own checks (countries: calls ${iso2Set(captured.call_countries) || '-'}, numbers ${iso2Set(captured.did_countries) || '-'})`);
    }
    Plan.create = realCreate; RoleFeature.bulkCreate = realBulk;
    const after = await fingerprint();
    const same = after.planHash === before.planHash && after.roleHash === before.roleHash;
    console.log(`   database unchanged by the check: ${same ? 'yes' : 'NO'}`);
    console.log(failed || !same ? '== --check FAILED: fix the above before --apply' : `== --check: ${todo.length} to create, all pass, nothing written. Re-run with --apply.`);
    process.exit(failed || !same ? 1 : 0);
  }

  const made = [];
  for (const { data } of todo) {
    const r = await call(ctl, asPayload(data));
    const ok = r.code < 300 && r.payload && r.payload.success !== false;
    const uuid = ok ? createdUuid(r.payload) : null;
    console.log(`   ${data.plan_name}: ${ok ? `created ${uuid || '(no uuid in the response)'}` : `FAILED ${r.code} ${JSON.stringify(r.payload).slice(0, 300)}`}`);
    if (!ok || !uuid) { failed = true; break; }
    made.push(uuid);
    const stored = await Plan.findOne({ where: { uuid }, raw: true });
    const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
    const bad = COUNTRY_FIELDS.filter((k) => iso2Set(parse(stored[k])) !== iso2Set(data[k]));
    if (bad.length) { console.log(`   ${data.plan_name}: stored countries differ from the file in ${bad.join(', ')}`); failed = true; break; }
  }

  const after = await fingerprint();
  console.log(`   after:  ${after.plans} plans, ${after.roleRows} role permission rows`);
  let changed = 0;
  for (const [uuid, h] of before.byUuid) if (after.byUuid.get(uuid) !== h) { changed++; console.log(`   CHANGED existing plan ${uuid}`); }
  for (const [k, h] of before.roleByKey) if (after.roleByKey.get(k) !== h) { changed++; console.log(`   CHANGED existing role permission ${k}`); }
  const newPlans = [...after.byUuid.keys()].filter((u) => !before.byUuid.has(u));
  const newRoles = [...after.roleByKey.keys()].filter((k) => !before.roleByKey.has(k));
  console.log(`   existing plans and role permissions changed: ${changed}`);
  console.log(`   new plans: ${newPlans.length}, new role permission rows: ${newRoles.length} (${newRoles.every((k) => newPlans.includes(k.split('|')[0])) ? 'all for the new plans' : 'SOME FOR OTHER PLANS'})`);
  if (changed || !newRoles.every((k) => newPlans.includes(k.split('|')[0]))) failed = true;
  console.log(failed ? '== FAILED' : `== done: created ${made.length}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERROR', e && e.stack || e); process.exit(1); });
