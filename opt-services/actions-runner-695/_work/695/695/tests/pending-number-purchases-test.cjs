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
  getPendingPurchase,
  rememberPendingPurchase,
  forgetPendingPurchase,
  viewPendingPurchases,
  reconcilePendingPurchases,
  pendingPurchaseNotice,
  agoWords,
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


/* --- the regression that cost the whole feature --- */
/* Two writes land for one number on every fax purchase: the dialog records WHO
   it is for, then the checkout records the purchase without an assignee. When
   the second replaced the first, `assignTo` was erased microseconds after being
   set and the number always arrived unassigned - the exact bug that buying from
   a person's row exists to prevent. The outcome must not depend on which write
   lands last. */
reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0, isFax: true, assignTo: { uuid: 'u-1', name: 'Priya Raman' } });
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 + 40, isFax: true });
check('a later write without an assignee does not erase one',
  getPendingPurchase('+12125550100')?.assignTo, { uuid: 'u-1', name: 'Priya Raman' });
check('and the earliest startedAt is kept - it is what the customer has waited since',
  getPendingPurchase('+12125550100')?.startedAt, T0);

/* The reverse order must work too, or the fix only holds for one call order. */
reset();
rememberPendingPurchase({ didNumber: '+13105550199', startedAt: T0, isFax: true });
rememberPendingPurchase({ didNumber: '+13105550199', startedAt: T0 + 40, isFax: true, assignTo: { uuid: 'u-2', name: 'Umar Ansari' } });
check('an assignee arriving in the later write is kept',
  getPendingPurchase('+13105550199')?.assignTo?.uuid, 'u-2');

check('no record for an unknown number', getPendingPurchase('+19995550000'), null);
check('a blank lookup is null', getPendingPurchase(''), null);


/* --- what the strip SAYS, which is the part a customer acts on --- */
/* 1 Oct 2026: an order stalled, the strip said "the authorization is cancelled
   and your card is not charged", and the card HAD been charged - the number was
   live at the carrier and only our record of it was missing. The browser cannot
   see the card either way, so the stalled notice may not speak for it. */
const stalled = pendingPurchaseNotice({
  didNumber: '+16146359495', status: 'unconfirmed', elapsedMs: 25 * 60_000, isFax: true,
});
const has = (text, needle) => text.toLowerCase().includes(needle.toLowerCase());

check('stalled: says the order could not be confirmed', has(stalled.text, 'could not confirm this order'), true);
check('stalled: says the card MAY have been charged', has(stalled.text, 'Your card may have been charged'), true);
check('stalled: says not to buy the number again', has(stalled.text, 'Do not buy this number again'), true);
check('stalled: says to contact support', has(stalled.text, 'contact support'), true);
check('stalled: quotes the number to give support', has(stalled.text, 'quote +16146359495'), true);
check('stalled: says how long ago', has(stalled.text, '25 minutes ago'), true);
check('stalled: the badge says it is not confirmed, and that it is a fax line', stalled.badge, 'Fax · Not confirmed');

/* The sentences that were untrue, and the shapes any rewording of them would
   take. Each is a claim about the card or the payment the browser cannot make. */
for (const claim of ['not charged', 'is cancelled', 'was cancelled', 'refund', 'Paid for', 'has been charged', 'was charged', 'failed']) {
  check(`stalled: never says "${claim}"`, has(stalled.text, claim), false);
}

const stalledVoice = pendingPurchaseNotice({
  didNumber: '+12125550100', status: 'unconfirmed', elapsedMs: 11 * 60_000,
});
check('stalled: a voice number is not called a fax', stalledVoice.badge, 'Not confirmed');

/* In time. "Authorized" is what the checkout was told; nothing here may say
   the order is finished, or what the carrier is doing - nobody has seen it. */
const waiting = pendingPurchaseNotice({
  didNumber: '+12125550100', status: 'provisioning', elapsedMs: 20_000, isFax: true,
});
check('waiting: the badge', waiting.badge, 'Fax · Setting up');
check('waiting: says the payment was authorized', has(waiting.text, 'Payment authorized'), true);
check('waiting: says where it will turn up', has(waiting.text, 'in the list below'), true);
check('waiting: does not speak for the carrier', has(waiting.text, 'carrier'), false);
check('waiting: does not say the card was charged', has(waiting.text, 'charged'), false);
check('waiting: does not tell anyone to contact support yet', has(waiting.text, 'support'), false);

/* The wording follows the status the store computes, end to end. */
reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0, isFax: true });
check('a purchase past the timeout gets the unconfirmed wording',
  viewPendingPurchases([], T0 + PROVISIONING_TIMEOUT_MS + 60_000).map((row) => pendingPurchaseNotice(row).badge),
  ['Fax · Not confirmed']);
check('and one inside it gets the setting-up wording',
  viewPendingPurchases([], T0 + 30_000).map((row) => pendingPurchaseNotice(row).badge),
  ['Fax · Setting up']);

check('agoWords: never "0 minutes"', agoWords(0), '1 minute ago');
check('agoWords: minutes', agoWords(11 * 60_000), '11 minutes ago');
check('agoWords: hours once minutes stop being readable', agoWords(5 * 3_600_000), '5 hours ago');
check('agoWords: days for a row left over the weekend', agoWords(3 * 86_400_000), '3 days ago');
check('agoWords: a nonsense duration does not print NaN', agoWords(Number.NaN), '1 minute ago');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
