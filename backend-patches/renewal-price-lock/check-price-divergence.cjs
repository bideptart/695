/* Does the pricing page promise what billing charges?
 *
 *   node check-price-divergence.cjs            # reads the live public plan list
 *   node check-price-divergence.cjs plans.json # or a captured response
 *
 * Exit 1 if any visible plan's advertised price differs from what the billing
 * path would charge for it. Read-only: one GET, no auth, no writes.
 *
 * WHY THIS EXISTS. Two functions decide a plan's price and they do not agree.
 *
 *   src/lib/pricing-cards.ts   priceView()    the page
 *     monthly -> original_price, ALWAYS. discount_enabled is honoured for the
 *     YEARLY row only.
 *
 *   dist/helpers/CommonHelper.js  getPlanCost()   the till
 *     plan_cost_obj.discount_enabled === true ? discount_price : original_price
 *     - for every row, monthly included, with no expiry, eligibility or cap.
 *
 * So arming a monthly discount changes what a customer is charged without
 * changing what they were shown. On 19 Sep 2026 Business phone Standard's live
 * MONTHLY row carried discount_enabled:true, discount:95, discount_price:1
 * against original_price:20: the page said $20 and the till said $1, a 95% gap
 * on a plan actively being sold. Nothing in the test suite could see it, because
 * the two halves live in different repositories.
 *
 * This is deliberately not a unit test of either function. It compares the two
 * definitions against the real catalogue, which is the only place the
 * disagreement is observable.
 */
const https = require('https');
const fs = require('fs');

const ORG = process.env.MCM_ORG_ID || 'a894b6f1-9b23-48e7-b3be-36297753d991';
const URL = process.env.MCM_PLAN_LIST || 'https://api2.mycountrymobile.com/api/plan/list';
/* Cloudflare answers 1010 to a bare script user agent. */
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36';

const rowFor = (plan, type) => {
  let cost = plan.cost;
  if (typeof cost === 'string') { try { cost = JSON.parse(cost); } catch { cost = []; } }
  return (Array.isArray(cost) ? cost : []).find((c) => String(c && c.type) === type) || null;
};
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/* What the page prints. Mirrors priceView(): the monthly discount is ignored. */
const advertisedMonthly = (plan) => num(rowFor(plan, 'MONTHLY')?.original_price);

/* What the till charges. Mirrors getPlanCost() exactly. */
const chargedFor = (row) =>
  row && row.discount_enabled === true ? num(row.discount_price) : num(row?.original_price);

const check = (plans) => {
  let bad = 0, checked = 0;
  for (const plan of plans) {
    const name = String(plan.plan_name || '(unnamed)');
    if (String(plan.billing_model || '').toUpperCase() === 'QUOTE') continue;
    for (const type of ['MONTHLY', 'YEARLY']) {
      const row = rowFor(plan, type);
      if (!row) continue;
      const charged = chargedFor(row);
      /* The page honours a YEARLY discount, so for that row the two agree by
         construction; only MONTHLY can diverge. Both are printed so the report
         reads as a full picture rather than a filtered one. */
      const advertised = type === 'MONTHLY' ? advertisedMonthly(plan) : (row.discount_enabled === true ? num(row.discount_price) : num(row.original_price));
      checked++;
      if (advertised === null || charged === null) continue;
      if (Math.abs(advertised - charged) > 0.0001) {
        bad++;
        const pct = advertised ? Math.round((1 - charged / advertised) * 100) : 0;
        console.log(`  DIVERGES  ${name} (${type})`);
        console.log(`            page says ${advertised}   till charges ${charged}   (${pct}% off, unadvertised)`);
        console.log(`            row: discount_enabled=${row.discount_enabled} discount=${row.discount} discount_price=${row.discount_price} original_price=${row.original_price}`);
      } else {
        console.log(`  ok        ${name} (${type})  ${advertised}`);
      }
    }
  }
  console.log(`\n  ${checked} price rows checked, ${bad} diverging`);
  if (bad) {
    console.log('\n  A diverging row means a customer is quoted one price and charged another.');
    console.log('  Either disarm the discount on the plan record, or advertise it on the page -');
    console.log('  but the two must say the same thing.');
  }
  return bad ? 1 : 0;
};

const fromJson = (text) => {
  const d = JSON.parse(text);
  return d?.data?.result?.rows || d?.rows || (Array.isArray(d) ? d : []);
};

if (process.argv[2]) {
  process.exit(check(fromJson(fs.readFileSync(process.argv[2], 'utf8'))));
} else {
  https.get(URL, { headers: { 'X-ORG-ID': ORG, 'User-Agent': UA } }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      if (res.statusCode !== 200) { console.error(`  plan list returned ${res.statusCode}`); process.exit(2); }
      try { process.exit(check(fromJson(body))); }
      catch (e) { console.error('  could not parse the plan list:', e.message); process.exit(2); }
    });
  }).on('error', (e) => { console.error('  request failed:', e.message); process.exit(2); });
}
