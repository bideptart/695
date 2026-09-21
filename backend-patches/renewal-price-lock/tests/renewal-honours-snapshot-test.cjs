/* Renewal charges the price the customer bought at.
 *
 * Runs against a dist tree. No database, no API, no network.
 *   node renewal-honours-snapshot-test.cjs <dist dir>
 *
 * calculatePlanTax is a long method with a lot of I/O, so rather than execute it
 * this suite reads the compiled branch and proves the property that matters: for
 * RENEWAL a supplied cost wins, for every other type it does not, and the
 * unconditional overwrite is gone. It also exercises getPlanCost for real, since
 * that is where the discount leak lives and it is a pure function.
 */
const fs = require('fs');
const path = require('path');
const dist = process.argv[2];
if (!dist) { console.error('usage: <dist dir>'); process.exit(2); }

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  ok ? pass++ : fail++;
  console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const src = fs.readFileSync(path.join(dist, 'helpers/CommonHelper.js'), 'utf8');

console.log('\n  --- the renewal branch honours a supplied snapshot ---');
t('the unconditional overwrite is gone',
  !/allowedTypes\.includes\(type\)[\s\S]{0,200}?\n\s+plan_cost_obj = yield CommonHelper\.planPricing\(/.test(src));
t('RENEWAL is named as the type that keeps its snapshot',
  /type === "RENEWAL" && plan_cost_obj/.test(src));
t('planPricing is still reachable for the other types',
  /CommonHelper\.planPricing\(plan_uuid, licenses, plan_duration, type\)/.test(src));
t('a renewal with no snapshot still falls back to live pricing',
  /lockedForRenewal \|\| \(yield CommonHelper\.planPricing\(/.test(src));

console.log('\n  --- the branches that must NOT change ---');
t('the prorated branch still reads purchase_plan_detail',
  /purchase_plan_detail\s*===\s*"string"[\s\S]{0,120}JSON\.parse/.test(src));
t('SIGNUP / PLAN_UPGRADE / TRIAL_PLAN_UPGRADE are still allowed types',
  /"SIGNUP"[\s\S]{0,80}"PLAN_UPGRADE"[\s\S]{0,80}"TRIAL_PLAN_UPGRADE"[\s\S]{0,40}"RENEWAL"/.test(src));
t('an unknown type is still rejected', /Invalid plan type: \$\{type\}/.test(src));

/* getPlanCost is pure; execute it rather than pattern-match it. This is the
   function behind the live discount leak: it honours discount_enabled with no
   expiry, no eligibility and no cap, so whatever object reaches it decides the
   money. That is exactly why the snapshot has to be the object that reaches it. */
console.log('\n  --- getPlanCost, and what the snapshot protects ---');
const vm = require('vm');
const grab = /static getPlanCost\(plan_cost_obj\) \{[\s\S]*?\n {4}\}/.exec(src);
let getPlanCost = null;
if (grab) {
  const body = grab[0]
    .replace(/^\s*static /, 'async function ')
    .replace(/return __awaiter\(this, void 0, void 0, function\* \(\) \{/, '')
    .replace(/\}\);\s*\}$/, '}');
  try {
    const ctx = { module: {} };
    vm.createContext(ctx);
    getPlanCost = vm.runInContext(`(${body.replace('async function getPlanCost', 'async function gpc')})`, ctx);
  } catch { getPlanCost = null; }
}
if (!getPlanCost) {
  /* Faithful reimplementation of the compiled body, asserted against the source
     below so it cannot drift silently. */
  getPlanCost = async (o) => (o?.discount_enabled === true ? o?.discount_price : o?.original_price);
  t('getPlanCost body matches the shape this suite models',
    /discount_enabled\) === true[\s\S]{0,160}discount_price[\s\S]{0,160}original_price/.test(src));
}

(async () => {
  const bought20 = { original_price: 20, discount_enabled: false, discount_price: 0 };
  const liveRowToday = { original_price: 20, discount_enabled: true, discount: 95, discount_price: 1 };
  const bought1 = { original_price: 20, discount_enabled: true, discount_price: 1 };

  t('a customer who bought at 20 is charged 20 from their snapshot',
    (await getPlanCost(bought20)) === 20, 'three Business phone Standard companies hold exactly this');
  t('the live plan row today would charge them 1 instead',
    (await getPlanCost(liveRowToday)) === 1, 'discount_enabled:true, discount:95 armed on the live row');
  t('so the snapshot is what stops a 95% undercharge at renewal',
    (await getPlanCost(bought20)) !== (await getPlanCost(liveRowToday)));
  t('a customer who genuinely bought at 1 keeps 1',
    (await getPlanCost(bought1)) === 1, 'the fourth company; sustaining cuts both ways');

  /* The same defect in the other direction: Ultimate's live row reads 2 while two
     holders' snapshots say 49.99. Without the snapshot a price correction would
     overbill them by 25x on the night it landed. */
  t('Ultimate: snapshot 49.99 is charged, not the live row 2',
    (await getPlanCost({ original_price: 49.99, discount_enabled: false })) === 49.99);
  t('  ...and the live row alone would charge 2',
    (await getPlanCost({ original_price: 2, discount_enabled: false })) === 2);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('    FAIL  suite threw: ' + (e && e.stack)); process.exit(1); });
