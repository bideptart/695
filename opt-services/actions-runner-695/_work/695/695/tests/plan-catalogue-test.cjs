/* How an allowance is read and said: unlimited as a word, "nothing was sent"
 * as that and never as zero, an included zero as pay-as-you-go.
 *
 * This file used to pin a list of four plans typed into the portal - their
 * prices, allowances and overage rates - "written down twice on purpose". No
 * screen read that list, and plans live in the database. The list is gone
 * (tests/no-typed-plan-prices-test.cjs keeps it gone); what is tested here is
 * what the library still does.
 */

const built = require('./plan-catalogue.build.cjs');
const {
  describeIncludedAllowance,
  describeAllowance,
  describeStoredAllowance,
  storedAllowanceIsUnlimited,
  describeBillingPeriod,
  describeBillingInterval,
  UNLIMITED,
  UNLIMITED_STORED_THRESHOLD,
} = built;

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
    failed += 1;
    console.log(`FAIL  ${name}\n        expected ${b}\n        got      ${a}`);
  }
};

/* No plan list, and nothing that reads one. */
is('the library exports no plan list and no lookup into one',
  ['PLANS', 'planByName', 'ratesForPlan', 'yearlySavingPercent'].filter((name) => name in built), []);

/* Unlimited, in both the forms it comes in. */
is('the word is printed as a word', describeAllowance(UNLIMITED, 'minutes'), 'Unlimited minutes');
is(
  'and so is the stored form',
  describeStoredAllowance(UNLIMITED_STORED_THRESHOLD, 'minutes'),
  'Unlimited minutes',
);
is('the sentinel is a whole number the column can hold', UNLIMITED_STORED_THRESHOLD, 999999999);
is('anything at or above it counts', storedAllowanceIsUnlimited(1000000000), true);
is('and an ordinary allowance does not', storedAllowanceIsUnlimited(1000), false);
is(
  'nothing is not zero minutes',
  describeStoredAllowance(null, 'minutes'),
  'Not available yet',
);
is('a real allowance is grouped for reading', describeStoredAllowance(1000, 'minutes'), '1,000 minutes');


/* Zero included is not the same sentence as zero left. */
is(
  'an included zero reads as pay as you go',
  describeIncludedAllowance(0, 'minutes'),
  'Pay as you go',
);
is(
  'a real allowance still reads as a number',
  describeIncludedAllowance(1000, 'minutes'),
  '1,000 minutes',
);
is(
  'and unlimited still reads as unlimited',
  describeIncludedAllowance('unlimited', 'minutes'),
  'Unlimited minutes',
);

/* How often a plan bills, from the months the record stores. */
is('one month is monthly', [describeBillingPeriod(1), describeBillingInterval(1)], ['month', 'Billed monthly']);
is('twelve is yearly', [describeBillingPeriod(12), describeBillingInterval('12')], ['year', 'Billed yearly']);
is('anything else is said as months', describeBillingInterval(3), 'Billed every 3 months');
is('nothing stored is not "monthly"', [describeBillingPeriod(null), describeBillingInterval(''), describeBillingPeriod(0)], [null, null, null]);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
