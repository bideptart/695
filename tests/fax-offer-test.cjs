/* Proves the number purchase flow can only ever offer a US local fax number.
 *
 * The country endpoint is not the authority on this. It reads
 * `fax_number_coverage.is_enabled`, which is a human decision in super-admin
 * and one UPDATE away from widening, and each country row carries a separate
 * toll-free flag. So if somebody enables Canada, or flips toll-free on for the
 * US, these assertions are what fail - deliberately, because widening the offer
 * is a product decision and should not happen by a row changing in a table.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-offer.ts --bundle --platform=node --format=cjs --outfile=tests/fax-offer.build.cjs
 */

const {
  FAX_COUNTRY_ISO,
  FAX_NUMBER_TYPE,
  offeredFaxCountries,
  offeredFaxTypes,
} = require('./fax-offer.build.cjs');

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

const country = (value, local, toll_free) => ({
  label: value,
  value,
  fax_number_types: { local, toll_free },
});

/* What the endpoint looked like before coverage was narrowed: 56 countries,
   mixed availability. Only one row may survive. */
const wideList = [
  country('AU', true, false),
  country('CA', true, true),
  country('GB', false, true),
  country('US', true, true),
  country('SK', false, false),
];

check(
  'a wide country list collapses to the United States',
  offeredFaxCountries(wideList).map((o) => o.value),
  ['US'],
);

/* Canada sells local fax and is still not offered. This is the assertion that
   fails the day somebody enables a second country. */
check(
  'another country that CAN sell local fax is still refused',
  offeredFaxCountries([country('CA', true, true)]),
  [],
);

/* The right flag on a row that cannot fill a local order is a dead end. */
check(
  'the US is dropped when it cannot sell local',
  offeredFaxCountries([country('US', false, true)]),
  [],
);
check(
  'lower-case iso codes still match',
  offeredFaxCountries([{ ...country('us', true, false), value: 'us' }]).length,
  1,
);

check('an empty list stays empty', offeredFaxCountries([]), []);
check('null is tolerated', offeredFaxCountries(null), []);
check('undefined is tolerated', offeredFaxCountries(undefined), []);
check(
  'a row with no fax flags at all is dropped',
  offeredFaxCountries([{ label: 'US', value: 'US' }]),
  [],
);

/* --- types --- */

/* Toll-free fax is not sold. A country row advertising it must not turn into a
   second card in front of the customer. */
check(
  'toll-free is never offered, even where the carrier has it',
  offeredFaxTypes(country('US', true, true)),
  [{ name: 'Local', id: 'local' }],
);
check(
  'local-only offers exactly one type',
  offeredFaxTypes(country('US', true, false)),
  [{ name: 'Local', id: 'local' }],
);
check(
  'toll-free-only offers nothing, rather than falling back to toll-free',
  offeredFaxTypes(country('US', false, true)),
  [],
);
check('no location offers nothing', offeredFaxTypes(null), []);

/* The constants the copy and the filters share. If these change, the sentence
   on the screen changes with them - that is the point of them being here. */
check('country constant', FAX_COUNTRY_ISO, 'US');
check('type constant', FAX_NUMBER_TYPE, 'local');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
