/* Proves how a fax add-on is charged.
 *
 * This is money arithmetic, so it gets a test - and the cases that matter most
 * are the ones where the honest answer is "we do not know". A missing rate must
 * come back null and be printed as unknown. If it ever comes back 0 it reads as
 * "free" on an invoice, and somebody is billed nothing for something that cost
 * us money, or told a price that was never true.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-billing.ts --bundle --platform=node --format=cjs --outfile=tests/fax-billing.build.cjs
 */

const {
  meteringAxisFor,
  allowanceState,
  usageCharge,
  quoteFaxAddOn,
  isBillable,
  ALLOWANCE_WARN_AT,
} = require('./fax-billing.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

/* --- the metering axis follows the cost --- */
check('local is measured in pages', meteringAxisFor('local'), 'page');
check('toll-free is measured in minutes', meteringAxisFor('toll_free'), 'minute');
check('international is measured in minutes', meteringAxisFor('international'), 'minute');
/* Anything we have not classified bills per minute: minutes are what the
   carrier charges us, so an unknown destination must not default to the
   cheaper, bundled treatment. */
check('an unknown type defaults to minutes, not pages', meteringAxisFor('mobile'), 'minute');
check('a missing type defaults to minutes', meteringAxisFor(null), 'minute');

/* --- the allowance --- */
const a = allowanceState(250, 1000);
check('allowance remaining', [a.used, a.remaining, a.exceededBy], [250, 750, 0]);
check('quarter used does not warn', a.shouldWarn, false);
check('at the warning line it warns', allowanceState(800, 1000).shouldWarn, true);
check('the warning line is four fifths', ALLOWANCE_WARN_AT, 0.8);
check('past the allowance, the excess is counted', allowanceState(1200, 1000).exceededBy, 200);
/* The warning has to fire BEFORE the charge, or it is just a bill. */
check('the warning precedes any overage', allowanceState(801, 1000).exceededBy === 0 && allowanceState(801, 1000).shouldWarn, true);

/* --- usage charges --- */
const allowance = { includedPages: 1000, overagePerPage: 0.02 };
check('inside the allowance costs nothing extra', usageCharge({ axis: 'page', pages: 999, allowance }), 0);
check('exactly at the allowance costs nothing extra', usageCharge({ axis: 'page', pages: 1000, allowance }), 0);
check('overage is charged per page', usageCharge({ axis: 'page', pages: 1100, allowance }), 2);
check('minute metering multiplies the call rate', usageCharge({ axis: 'minute', minutes: 3, ratePerMinute: 0.02 }), 0.06);

/* Unknown must never read as free. These are the assertions that matter. */
check('no overage rate is unknown, not free',
  usageCharge({ axis: 'page', pages: 1100, allowance: { includedPages: 1000, overagePerPage: null } }), null);
check('no per-minute rate is unknown, not free',
  usageCharge({ axis: 'minute', minutes: 5, ratePerMinute: null }), null);
check('no allowance at all is unknown, not free',
  usageCharge({ axis: 'page', pages: 10, allowance: null }), null);
/* Minute destinations get no free minutes - the carrier bills from the first
   second, so bundling them would give away something with a hard cost. */
check('minute metering has no free allowance',
  usageCharge({ axis: 'minute', minutes: 1, ratePerMinute: 0.02 }), 0.02);

/* --- the add-on quote --- */
check('a mid-cycle add-on is prorated, plus any setup fee',
  quoteFaxAddOn({ monthlyPrice: 10, setupFee: 1.5, planDays: 30, remainingDays: 15 }),
  { monthlyPrice: 10, dueToday: 6.5, setupFee: 1.5 });
check('a full period charges the full month',
  quoteFaxAddOn({ monthlyPrice: 10, planDays: 30, remainingDays: 30 }).dueToday, 10);
/* No price in the catalogue yet is a real state - this module holds no figures
   of its own, by design. It must say so rather than quoting zero. */
check('no catalogue price quotes unknown, not free',
  quoteFaxAddOn({ monthlyPrice: null, planDays: 30, remainingDays: 15 }),
  { monthlyPrice: null, dueToday: null, setupFee: 0 });

/* --- the rule that protects the invoice --- */
check('an active number is billable', isBillable('active'), true);
/* The reported bug, as a billing rule: the purchase call only authorizes, and
   the number may never arrive. Billing follows the number, not the payment. */
check('a number still provisioning is NOT billed', isBillable('provisioning'), false);
check('a number that failed to provision is NOT billed', isBillable('failed'), false);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
