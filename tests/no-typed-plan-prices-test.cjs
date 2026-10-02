/* Proves no plan price list is kept in the portal.
 *
 * Plans - their names, prices, seat minimums and allowances - live in the
 * database, are edited in the back office and reach the portal from
 * `GET /api/plan/list`. Three files used to carry price lists of their own:
 *
 *   src/lib/pricing-fallback.ts  a Sell ladder and a Support ladder, three
 *       rungs each with monthly, quarterly, half-yearly and yearly prices,
 *       which the public pricing page printed whenever the plan list showed no
 *       plan on that line - so a line the provider had hidden stayed on sale,
 *       at figures the back office could not change;
 *   src/lib/plan-catalogue.ts    `PLANS`: four plans with a price, allowances
 *       and overage rates each, which no screen read any more;
 *   src/lib/product-plans.ts     a price and a seat minimum beside every tier
 *       of the writing, and a flat annual discount, which the Plans & pricing
 *       screen printed when it had no price list.
 *
 * All three are gone. This reads the sources and fails if a plan list or a
 * plan price is typed in again. The reading is tested against a copy of what
 * was removed (ITS CONTROL), so it cannot pass by not looking.
 *
 * NOT covered, on purpose, and still in product-plans.ts as decisions for the
 * owner: figures inside the feature WORDING ("100 text messages a month") and
 * the dialer's per-minute rates. They are sentences and rates, not plan
 * prices, and are listed in the report that came with this test.
 *
 * Run by `npm run test:core`, which compiles the sources fresh.
 */

const fs = require('fs');
const path = require('path');

const productPlans = require('./product-plans.build.cjs');
const productPlansLive = require('./product-plans-live.build.cjs');
const planCatalogue = require('./plan-catalogue.build.cjs');
const pricingCards = require('./pricing-cards.build.cjs');

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
};

const SRC = path.join(__dirname, '..', 'src');
const sourceOf = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
/* Comments say what used to be here, by name. Only the code is judged. */
const codeOf = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * Every way a plan price can be typed into a file, as a list of what was
 * found. Empty means none.
 *
 *   - a plan list or a price ladder declared by name (`PLANS`, `..._LADDER`),
 *     or a flat discount to price a year with;
 *   - a plan's figure given a number: what a seat costs by the month, the
 *     quarter, the half year or the year, how few seats may be bought, or what
 *     a minute or a text costs past an allowance.
 */
const typedPlanPrices = (source) => {
  const code = codeOf(source);
  const found = [];
  for (const match of code.matchAll(/\b(?:const|let|var)\s+(PLANS|[A-Z_]*LADDERS?|ANNUAL_DISCOUNT)\b/g)) found.push(`declares ${match[1]}`);
  for (const match of code.matchAll(/\b(monthlyPerSeat|yearlyPerSeat|annualPrice|minimumSeats|monthly|quarterly|sixMonth|yearList|yearCharged|domesticMinuteRate|smsRate|original_price|discount_price)\s*:\s*-?\d/g)) {
    found.push(`${match[1]} given a number`);
  }
  return [...new Set(found)];
};

/* ---- the files -------------------------------------------------------------- */

check('src/lib/pricing-fallback.ts is gone', fs.existsSync(path.join(SRC, 'lib', 'pricing-fallback.ts')), false);
for (const rel of ['lib/plan-catalogue.ts', 'lib/product-plans.ts', 'lib/product-plans-live.ts', 'lib/pricing-cards.ts', 'pages/pricing/index.tsx', 'pages/pricing/plan-cards.tsx', 'pages/admin-settings/billing/plans-pricing/index.tsx']) {
  check(`src/${rel} types no plan price`, typedPlanPrices(sourceOf(rel)), []);
}

/* Nothing anywhere in the portal reaches for the ladder. */
const everything = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) everything.push(codeOf(fs.readFileSync(full, 'utf8')));
  }
};
walk(SRC);
const all = everything.join('\n');
check('no file imports the ladder, or asks for a plan the list did not send', /pricing-fallback|withCatalogueLines|catalogueCards|catalogue_only/.test(all), false);
check('no file reads the typed plan list', /\b(planByName|ratesForPlan|yearlySavingPercent)\b/.test(all), false);
check('no file prices a year with a flat discount', /\b(ANNUAL_DISCOUNT|annualPerSeat|tierAnnual)\b/.test(all), false);

/* ITS CONTROL. The same reading, of what the three files used to say. */
const WAS_IN_PRICING_FALLBACK = `
export const SELL_LADDER: LadderRung[] = [
  { tier: 'Essentials', rank: 1, seats: 3, monthly: 45, quarterly: 135, sixMonth: 270, yearList: 540, yearCharged: 420 },
];`;
const WAS_IN_PLAN_CATALOGUE = `
export const PLANS: PlanDefinition[] = [
  { id: 'starter', name: 'Starter', monthlyPerSeat: 18, yearlyPerSeat: null, overage: { domesticMinuteRate: 0.02, smsRate: 0.04 } },
];`;
const WAS_IN_PRODUCT_PLANS = `
export const ANNUAL_DISCOUNT = 0.15;
export const PRODUCTS = [{ id: 'business-phone', tiers: [{ id: 'phone-standard', name: 'Standard', monthlyPerSeat: 20, minimumSeats: 1 }] }];`;
check('the reading catches the ladder pricing-fallback.ts had', typedPlanPrices(WAS_IN_PRICING_FALLBACK),
  ['declares SELL_LADDER', 'monthly given a number', 'quarterly given a number', 'sixMonth given a number', 'yearList given a number', 'yearCharged given a number']);
check('and the list plan-catalogue.ts had', typedPlanPrices(WAS_IN_PLAN_CATALOGUE),
  ['declares PLANS', 'monthlyPerSeat given a number', 'domesticMinuteRate given a number', 'smsRate given a number']);
check('and the prices product-plans.ts had', typedPlanPrices(WAS_IN_PRODUCT_PLANS),
  ['declares ANNUAL_DISCOUNT', 'monthlyPerSeat given a number', 'minimumSeats given a number']);
check('a price mentioned in a comment is not code', typedPlanPrices(`/* PLANS used to say monthlyPerSeat: 18 */\nexport const x = 1; // monthly: 45`), []);
check('a price read off a record is not a typed one', typedPlanPrices(`const tier = { monthlyPerSeat: monthlyOf(plan), annualPrice: annualOf(plan), minimumSeats: minimumSeatsOf(plan) };`), []);

/* ---- what the compiled files export ----------------------------------------- */

check('plan-catalogue exports no plan list and no lookup into one',
  ['PLANS', 'planByName', 'ratesForPlan', 'yearlySavingPercent'].filter((name) => name in planCatalogue), []);
check('product-plans exports no discount to price a year with', ['ANNUAL_DISCOUNT', 'annualPerSeat'].filter((name) => name in productPlans), []);
check('nor does the live catalogue', 'tierAnnual' in productPlansLive, false);
check('the writing carries no price and no seat minimum for any tier',
  productPlans.PRODUCTS.flatMap((p) => p.tiers).filter((tier) => 'monthlyPerSeat' in tier || 'annualPrice' in tier || 'minimumSeats' in tier).map((tier) => tier.id), []);
check('the writing is still there to be joined to the records', productPlans.PRODUCTS.every((p) => p.tiers.length > 0 && p.tiers.every((tier) => tier.who && tier.features.length > 0)), true);

/* ---- the plans a screen shows are the list's ----------------------------------- */

/* With no plan on the list, nothing is built - not a product, not a tier, not
   a tab. */
check('no records, no products', productPlansLive.productsFromPlans([]), []);
check('no records, no tabs', pricingCards.visibleProducts([]), []);
const sellHidden = [
  { uuid: 'a', plan_name: 'Business phone Standard', product_line: 'BUSINESS', show_on_pricing: 1, status: 'A', cost: [{ type: 'MONTHLY', original_price: 21.5 }] },
  { uuid: 'b', plan_name: 'Sell Essentials', product_line: 'SELL', show_on_pricing: 0, status: 'A', cost: [{ type: 'MONTHLY', original_price: 46.5 }] },
];
check('a line whose every plan is hidden has no tab', pricingCards.visibleProducts(sellHidden), ['BUSINESS']);
check('and no plan to show under it', pricingCards.plansForProduct(sellHidden, 'SELL'), []);
check('a price on a card is the record\'s', pricingCards.priceView(sellHidden[0], 'MONTHLY').perMonth, 21.5);

console.log(`no-typed-plan-prices: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
