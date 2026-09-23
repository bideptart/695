/* Proves the checkout quotes a fax number at the price the card is charged.
 *
 * This is money arithmetic reproduced on the client, so it is only correct for
 * as long as it matches the server. The two sources it mirrors:
 *
 *   FaxController.buyFaxDidNumber  - prorated(monthly) + setupFee, to the cent
 *   CommonHelper.calculateDeductCost - monthly / planDays * remainingDays,
 *                                      rounded to the cent, floored at 0.51
 *
 * The case worth keeping is the one that shipped: a country that sells fax but
 * has no voice package must produce a price, not NaN. That was "Pay $NaN due
 * today" on a live checkout button.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-pricing.ts --bundle --platform=node --format=cjs --outfile=tests/fax-pricing.build.cjs
 */

const {
  readFaxPackageCost,
  proratedFaxCost,
  remainingPlanDays,
  buildFaxBillingDetails,
} = require('./fax-pricing.build.cjs');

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

/* --- reading the package --- */

const country = {
  fax_costs: {
    local: { isAvailable: true, cost: 3, setupFee: 1.5 },
    toll_free: { isAvailable: true, cost: 12, setupFee: 0 },
  },
};

check('local cost', readFaxPackageCost(country, 'local'), {
  monthly: 3,
  setupFee: 1.5,
  isAvailable: true,
});
check('toll-free cost', readFaxPackageCost(country, 'toll_free'), {
  monthly: 12,
  setupFee: 0,
  isAvailable: true,
});

/* The column is JSON and comes back as a string often enough that the server
   parses it defensively too. */
check(
  'cost read from a JSON string',
  readFaxPackageCost({ fax_costs: { local: '{"isAvailable":true,"cost":4}' } }, 'local'),
  { monthly: 4, setupFee: 0, isAvailable: true },
);

/* A country with no fax package at all says so, rather than saying zero. */
check('no package is unknown, not free', readFaxPackageCost({}, 'local'), {
  monthly: null,
  setupFee: 0,
  isAvailable: false,
});

/* --- proration, against calculateDeductCost --- */

check('half a 30-day month of a $3 number', proratedFaxCost(3, 30, 15), 1.5);
check('a full period costs the full month', proratedFaxCost(12, 30, 30), 12);
check('rounded to the cent', proratedFaxCost(10, 30, 7), 2.33);

/* The server floors any non-zero charge at 0.51, because Stripe will not take
   less. A client quote that ignored this would under-quote the cheapest case. */
check('tiny charges are floored at 0.51', proratedFaxCost(1, 360, 30), 0.51);
check('a spent period charges nothing', proratedFaxCost(5, 30, 0), 0);

/* Unknowable inputs stay unknown all the way out - never 0, which would read as
   "free" on a checkout button. */
check('no monthly price stays unknown', proratedFaxCost(null, 30, 15), null);
check('no plan length stays unknown', proratedFaxCost(3, 0, 15), null);

/* --- remaining days, against calculateRemainingAndPlanDays --- */

const inDays = (days) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

check('a period ending today is spent', remainingPlanDays(inDays(0)), 0);
check('ten days left', remainingPlanDays(inDays(10)), 10);
check('a past date is spent', remainingPlanDays(inDays(-5)), 0);
check('no date is unknown', remainingPlanDays(null), null);

/* --- the whole quote --- */

const quote = buildFaxBillingDetails({
  location: country,
  numberTypeValue: 'local',
  planDuration: 1,
  planExpirationDate: inDays(15),
});
check('quoted monthly price', quote.original_price, 3);
check('quoted prorated charge', quote.prorated_cost, 1.5);
check('quoted setup fee', quote.setup_cost, 1.5);

/* The defect this file exists for: fax sells in countries the voice package
   does not cover, and the old quote multiplied `undefined` into the total. */
const unknown = buildFaxBillingDetails({
  location: {},
  numberTypeValue: 'local',
  planDuration: 1,
  planExpirationDate: inDays(15),
});
check('an unpriced country is null, never NaN', unknown.prorated_cost, null);
check('and its monthly price is null too', unknown.original_price, null);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
