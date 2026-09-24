/* Creates the Support (CX) and Sell plans through default-api's own admin
   handler - PlansController.upsert - so the validation, the price checks, the
   rung check and the default role permissions are exactly what the super-admin
   "Add plan" button does. Nothing is written with a hand-rolled INSERT.

   Run from the API directory with its environment loaded (apply.sh does this):
     node create.js <dir-with-json> --check    read-only preflight
     node create.js <dir-with-json> --apply    create, then verify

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
const Plan = require(path.join(API, 'dist/models/Plan')).default;
const RoleFeature = require(path.join(API, 'dist/models/RoleFeature')).default;

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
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
  if (!APPLY) { console.log(`== --check: ${todo.length} to create, nothing written. Re-run with --apply.`); process.exit(0); }

  const ctl = controller();
  const made = [];
  for (const { data } of todo) {
    const r = await call(ctl, JSON.parse(JSON.stringify(data)));
    const ok = r.code < 300 && r.payload && r.payload.success !== false;
    const uuid = ok && r.payload.data && (r.payload.data.uuid || (r.payload.data.dataValues || {}).uuid);
    console.log(`   ${data.plan_name}: ${ok ? `created ${uuid}` : `FAILED ${r.code} ${JSON.stringify(r.payload).slice(0, 300)}`}`);
    if (!ok) { failed = true; break; }
    made.push(uuid);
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
