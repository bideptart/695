/* Proves a paid-for number is visible in the inventory before it exists.
 *
 * The reported bug: bought a fax number, told "successful", nothing ever
 * appeared, never heard another word. The gap is real - the server creates no
 * row until the webhook provisions - so the inventory has to carry the pending
 * purchase itself, and has to be honest about what it does not know.
 *
 * The rule under test: past the timeout the row reads UNCONFIRMED, never
 * "failed". The browser cannot see the webhook. Calling a slow order broken is
 * the same lie as calling a broken order successful.
 */

const store = new Map();
global.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  },
};

const {
  rememberPendingPurchase,
  forgetPendingPurchase,
  viewPendingPurchases,
  reconcilePendingPurchases,
  PROVISIONING_TIMEOUT_MS,
} = require('./pending-number-purchases.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};
const reset = () => store.clear();

const T0 = 1_000_000;

reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0, isFax: true });
check('a fresh purchase shows as provisioning',
  viewPendingPurchases([], T0 + 5000).map((p) => [p.didNumber, p.status]),
  [['+12125550100', 'provisioning']]);

/* The ordinary happy path: the webhook lands, the number appears, the pending
   row must disappear - otherwise the customer sees it twice and cannot tell
   which is real. */
check('once the number is in the inventory the pending row is gone',
  viewPendingPurchases([{ did_number: '+12125550100' }], T0 + 5000),
  []);
check('formatting differences still count as arrived',
  viewPendingPurchases([{ did_number: '+1 (212) 555-0100' }], T0 + 5000),
  []);

/* The reported bug. It must NOT read as failed. */
check('past the timeout it reads unconfirmed, not failed',
  viewPendingPurchases([], T0 + PROVISIONING_TIMEOUT_MS + 1).map((p) => p.status),
  ['unconfirmed']);

/* And it must survive a reload - a toast does not, which is the whole point. */
check('the pending row survives a page reload',
  viewPendingPurchases([], T0 + 60_000).length, 1);

reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 });
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 + 100 });
check('buying the same number twice records it once',
  viewPendingPurchases([], T0 + 1000).length, 1);

reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 });
rememberPendingPurchase({ didNumber: '+13105550199', startedAt: T0 });
reconcilePendingPurchases([{ did_number: '+12125550100' }]);
check('reconcile drops only the arrived one',
  viewPendingPurchases([], T0 + 1000).map((p) => p.didNumber), ['+13105550199']);

forgetPendingPurchase('+13105550199');
check('dismiss removes it', viewPendingPurchases([], T0 + 1000), []);

reset();
rememberPendingPurchase({ didNumber: '', startedAt: T0 });
check('a blank number is never recorded', viewPendingPurchases([], T0), []);

/* Storage is hostile in private modes; a checkout must not die over a note. */
reset();
const hostile = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
const realStorage = global.window.localStorage;
global.window.localStorage = hostile;
let threw = false;
try { rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 }); viewPendingPurchases([], T0); }
catch { threw = true; }
global.window.localStorage = realStorage;
check('blocked storage never throws', threw, false);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
