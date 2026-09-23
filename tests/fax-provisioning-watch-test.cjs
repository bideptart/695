/* Proves the checkout stops claiming a fax number it has not seen.
 *
 * The reported bug: "purchase successful", no number, ever. The purchase call
 * only AUTHORIZES a card; the number is ordered later by the Stripe webhook,
 * and when that fails the backend rolls back and notifies nobody. So the screen
 * has to confirm the number rather than assume it.
 *
 * The rule under test is which way to be wrong. Reporting a slow order as
 * failed is as bad as reporting a failed one as done, so a number that has not
 * arrived is UNCONFIRMED - never "failed".
 */

const {
  listHasNumber,
  watchFaxNumberArrival,
} = require('./fax-provisioning-watch.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

const wrap = (rows) => ({ data: { data: { result: { rows } } } });

/* --- finding the number in whatever shape the list comes back as --- */
check('finds it by did_number', listHasNumber(wrap([{ did_number: '+12125550100' }]), '+12125550100'), true);
check('formatting is ignored', listHasNumber(wrap([{ did_number: '+1 (212) 555-0100' }]), '12125550100'), true);
check('a different number is not a match', listHasNumber(wrap([{ did_number: '+12125550101' }]), '+12125550100'), false);
check('an empty list is not a match', listHasNumber(wrap([]), '+12125550100'), false);

/* Shapes seen across deployments - a parsing miss here would report a number
   that DID arrive as missing, and send the customer to support for nothing. */
check('result as a bare array', listHasNumber({ data: { data: { result: [{ number: '+12125550100' }] } } }, '+12125550100'), true);
check('result.data array', listHasNumber({ data: { result: { data: [{ phone_number: '+12125550100' }] } } }, '+12125550100'), true);
check('a malformed response is not a match', listHasNumber(null, '+12125550100'), false);
check('no number to look for', listHasNumber(wrap([{ did_number: '+12125550100' }]), ''), false);

/* --- the watch --- */
const noWait = async () => {};

(async () => {
  check(
    'a number already there is confirmed at once',
    await watchFaxNumberArrival({
      didNumber: '+12125550100',
      fetchNumbers: async () => wrap([{ did_number: '+12125550100' }]),
      wait: noWait,
    }),
    'arrived',
  );

  /* The ordinary case: provisioning takes a few seconds. */
  let calls = 0;
  check(
    'a number that turns up on the third poll is confirmed',
    await watchFaxNumberArrival({
      didNumber: '+12125550100',
      fetchNumbers: async () => (++calls >= 3 ? wrap([{ did_number: '+12125550100' }]) : wrap([])),
      wait: noWait,
    }),
    'arrived',
  );

  /* The reported bug. It must NOT come back "arrived". */
  let clock = 0;
  check(
    'a number that never arrives is unconfirmed, not success',
    await watchFaxNumberArrival({
      didNumber: '+12125550100',
      fetchNumbers: async () => wrap([]),
      wait: noWait,
      now: () => (clock += 10000),
      timeoutMs: 90000,
    }),
    'unconfirmed',
  );

  /* A flaky list must not be read as a failed purchase while time remains. */
  clock = 0;
  let attempts = 0;
  check(
    'poll errors do not end the watch early',
    await watchFaxNumberArrival({
      didNumber: '+12125550100',
      fetchNumbers: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('network');
        return wrap([{ did_number: '+12125550100' }]);
      },
      wait: noWait,
      now: () => (clock += 1000),
    }),
    'arrived',
  );

  check(
    'no number to watch is unconfirmed rather than a hang',
    await watchFaxNumberArrival({ didNumber: '', fetchNumbers: async () => wrap([]), wait: noWait }),
    'unconfirmed',
  );

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
