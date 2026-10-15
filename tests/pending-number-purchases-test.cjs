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
    removeItem: (k) => store.delete(k),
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
  PENDING_RECORD_TTL_MS,
  pendingOwnerOf,
  isLivePendingFor,
  handOverOffers,
  handOverQuestion,
} = require('./pending-number-purchases.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};
const reset = () => store.clear();

const KEY = 'mcm.pendingNumberPurchases.v1';
const stored = () => JSON.parse(store.get(KEY) || '[]');
const plant = (rows) => store.set(KEY, JSON.stringify(rows));

/* A note is for one person in one company (since 2 Oct 2026). */
const ME = { userUuid: 'u-me', companyUuid: 'c-me' };
/* "A moment ago": a note is only read for a day after its purchase started,
   so the clock these run against is the real one. */
const T0 = Date.now() - 1000;

reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0, isFax: true }, ME);
check('a fresh purchase shows as provisioning',
  viewPendingPurchases([], ME, T0 + 5000).map((p) => [p.didNumber, p.status]),
  [['+12125550100', 'provisioning']]);

/* The ordinary happy path: the webhook lands, the number appears, the pending
   row must disappear - otherwise the customer sees it twice and cannot tell
   which is real. */
check('once the number is in the inventory the pending row is gone',
  viewPendingPurchases([{ did_number: '+12125550100' }], ME, T0 + 5000),
  []);
check('formatting differences still count as arrived',
  viewPendingPurchases([{ did_number: '+1 (212) 555-0100' }], ME, T0 + 5000),
  []);

/* The reported bug. It must NOT read as failed. */
check('past the timeout it reads unconfirmed, not failed',
  viewPendingPurchases([], ME, T0 + PROVISIONING_TIMEOUT_MS + 1).map((p) => p.status),
  ['unconfirmed']);

/* And it must survive a reload - a toast does not, which is the whole point. */
check('the pending row survives a page reload',
  viewPendingPurchases([], ME, T0 + 60_000).length, 1);

reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 }, ME);
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 + 100 }, ME);
check('buying the same number twice records it once',
  viewPendingPurchases([], ME, T0 + 1000).length, 1);

reset();
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 }, ME);
rememberPendingPurchase({ didNumber: '+13105550199', startedAt: T0 }, ME);
reconcilePendingPurchases([{ did_number: '+12125550100' }], ME);
check('reconcile drops only the arrived one',
  viewPendingPurchases([], ME, T0 + 1000).map((p) => p.didNumber), ['+13105550199']);

forgetPendingPurchase('+13105550199', ME);
check('dismiss removes it', viewPendingPurchases([], ME, T0 + 1000), []);
check('and an empty store leaves no key behind', store.has(KEY), false);

reset();
rememberPendingPurchase({ didNumber: '', startedAt: T0 }, ME);
check('a blank number is never recorded', viewPendingPurchases([], ME, T0), []);

/* Storage is hostile in private modes; a checkout must not die over a note. */
reset();
const hostile = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
const realStorage = global.window.localStorage;
global.window.localStorage = hostile;
let threw = false;
try { rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 }, ME); viewPendingPurchases([], ME, T0); forgetPendingPurchase('+12125550100', ME); }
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
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0, isFax: true, assignTo: { uuid: 'u-1', name: 'Priya Raman' } }, ME);
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0 + 40, isFax: true }, ME);
check('a later write without an assignee does not erase one',
  getPendingPurchase('+12125550100', ME)?.assignTo, { uuid: 'u-1', name: 'Priya Raman' });
check('and the earliest startedAt is kept - it is what the customer has waited since',
  getPendingPurchase('+12125550100', ME)?.startedAt, T0);

/* The reverse order must work too, or the fix only holds for one call order. */
reset();
rememberPendingPurchase({ didNumber: '+13105550199', startedAt: T0, isFax: true }, ME);
rememberPendingPurchase({ didNumber: '+13105550199', startedAt: T0 + 40, isFax: true, assignTo: { uuid: 'u-2', name: 'Umar Ansari' } }, ME);
check('an assignee arriving in the later write is kept',
  getPendingPurchase('+13105550199', ME)?.assignTo?.uuid, 'u-2');

check('no record for an unknown number', getPendingPurchase('+19995550000', ME), null);
check('a blank lookup is null', getPendingPurchase('', ME), null);


/* --- whose note it is, and for how long ------------------------------------ */
/* A note used to be a number and a time. The Numbers page read whatever was in
   storage and, for a fax number carrying `assignTo`, handed the line to whoever
   it named without asking. Storage is not something the server vouches for: a
   note left by the last person at a shared desk, or planted, moved who receives
   a line's faxes. */
const OTHER_PERSON = { userUuid: 'u-other', companyUuid: 'c-me' };
const OTHER_COMPANY = { userUuid: 'u-me', companyUuid: 'c-other' };
const note = (extra = {}) => ({ didNumber: '+16146359495', startedAt: T0, isFax: true, owner: ME, expiresAt: T0 + PENDING_RECORD_TTL_MS, ...extra });

check('the owner is read off the signed-in user', pendingOwnerOf({ uuid: 'u-me', company_uuid: 'c-me' }), ME);
check('or off the places the same ids also live', pendingOwnerOf({ user_info: { uuid: 'u-me' }, company_info: { uuid: 'c-me' } }), ME);
check('a user who is not loaded yet is nobody', [pendingOwnerOf(undefined), pendingOwnerOf({}), pendingOwnerOf({ uuid: 'u-me' }), pendingOwnerOf({ company_uuid: 'c-me' })], [null, null, null, null]);

reset();
rememberPendingPurchase({ didNumber: '+16146359495', startedAt: T0, isFax: true }, ME);
check('a note is written with who it is for', stored()[0].owner, ME);
check('and when it stops counting: a day after the purchase started', stored()[0].expiresAt, T0 + PENDING_RECORD_TTL_MS);
check('nobody to write it for: nothing is written', (reset(), rememberPendingPurchase({ didNumber: '+16146359495', startedAt: T0 }, null), store.has(KEY)), false);
check('the owner in the purchase itself is not believed', (reset(), rememberPendingPurchase({ didNumber: '+16146359495', startedAt: T0, owner: OTHER_PERSON }, ME), stored()[0].owner), ME);

/* A note with no owner: every one written before 2 Oct 2026, and anything
   planted by somebody who did not know better. */
reset();
plant([{ didNumber: '+16146359495', startedAt: T0, isFax: true, assignTo: { uuid: 'u-attacker', name: 'Ada Lovelace' } }]);
check('a note that says nobody it is for is not shown', viewPendingPurchases([], ME, T0 + 5000), []);
check('and is deleted on sight', store.has(KEY), false);

reset();
plant([note({ owner: OTHER_PERSON })]);
check('a note for a colleague is not shown to me', viewPendingPurchases([], ME, T0 + 5000), []);
check('and is deleted, so it cannot wait for them either', store.has(KEY), false);

reset();
plant([note({ owner: OTHER_COMPANY })]);
check('nor one for me in another company', viewPendingPurchases([], ME, T0 + 5000), []);
check('which is deleted too', store.has(KEY), false);

reset();
plant([note(), note({ didNumber: '+13105550199', owner: OTHER_PERSON }), 'junk', null, { startedAt: T0, owner: ME }]);
check('mine is kept and read', viewPendingPurchases([], ME, T0 + 5000).map((p) => p.didNumber), ['+16146359495']);
check('and the rest of what was there is gone', stored().map((p) => p.didNumber), ['+16146359495']);

/* Before anybody is known, nothing is read and NOTHING IS DELETED: "the user
   has not loaded yet" is not "this note is somebody else's". */
reset();
plant([note()]);
check('with nobody loaded nothing is shown', [viewPendingPurchases([], null, T0 + 5000), handOverOffers([{ did_number: '+16146359495' }], null), getPendingPurchase('+16146359495', null)], [[], [], null]);
reconcilePendingPurchases([{ did_number: '+16146359495' }], null);
forgetPendingPurchase('+16146359495', null);
check('and the note is still there for when they are', stored().length, 1);

/* A day, and no longer. */
reset();
plant([note()]);
check('inside a day it counts', isLivePendingFor(note(), ME, T0 + PENDING_RECORD_TTL_MS - 1), true);
check('a day on it does not', isLivePendingFor(note(), ME, T0 + PENDING_RECORD_TTL_MS), false);
check('and it is removed when it is next read', (viewPendingPurchases([], ME, T0 + PENDING_RECORD_TTL_MS + 1), store.has(KEY)), false);
check('a later expiry written into the note does not lengthen its day', isLivePendingFor(note({ expiresAt: T0 + 365 * PENDING_RECORD_TTL_MS }), ME, T0 + PENDING_RECORD_TTL_MS + 1), false);
check('an earlier one shortens it', isLivePendingFor(note({ expiresAt: T0 + 60_000 }), ME, T0 + 60_001), false);
check('a note that starts next week is not believed', isLivePendingFor(note({ startedAt: T0 + 7 * PENDING_RECORD_TTL_MS, expiresAt: undefined }), ME, T0), false);
check('a note with no start time is not believed', [isLivePendingFor(note({ startedAt: undefined }), ME, T0), isLivePendingFor(note({ startedAt: 'soon' }), ME, T0), isLivePendingFor(note({ startedAt: 0 }), ME, T0)], [false, false, false]);

/* A number is text, shaped like a number. It is printed on the page, so a note
   may not smuggle a sentence in there, and a value that is not text is not a
   number at all. */
check('a number that is not text is not a note', [
  isLivePendingFor(note({ didNumber: 16146359495 }), ME, T0),
  isLivePendingFor(note({ didNumber: ['+16146359495'] }), ME, T0),
  isLivePendingFor(note({ didNumber: { toString: () => '+16146359495' } }), ME, T0),
  isLivePendingFor(note({ didNumber: null }), ME, T0),
], [false, false, false, false]);
check('nor is text that is more than a number', [
  isLivePendingFor(note({ didNumber: '+16146359495 - call 555 0100 to confirm your card' }), ME, T0),
  isLivePendingFor(note({ didNumber: '<b>+16146359495</b>' }), ME, T0),
  isLivePendingFor(note({ didNumber: '=16146359495' }), ME, T0),
  isLivePendingFor(note({ didNumber: '1'.repeat(40) }), ME, T0),
], [false, false, false, false]);
check('a number written the ways people write one is', [
  isLivePendingFor(note({ didNumber: '+16146359495' }), ME, T0),
  isLivePendingFor(note({ didNumber: '+1 (614) 635-9495' }), ME, T0),
  isLivePendingFor(note({ didNumber: '614.635.9495' }), ME, T0),
  isLivePendingFor(note({ didNumber: ' +16146359495 ' }), ME, T0),
], [true, true, true, true]);
check('a note is an object, not a list', isLivePendingFor([note()], ME, T0), false);
check('and what would not be read back is not written', (reset(), rememberPendingPurchase({ didNumber: '+1614 call me', startedAt: T0 }, ME), rememberPendingPurchase({ didNumber: 16146359495, startedAt: T0 }, ME), store.has(KEY)), false);

/* What is under the key and is not a list of notes at all is removed, not
   stepped over on every look. */
for (const [what, value] of [['text that is not JSON', '{not json'], ['JSON that is not a list', '{"didNumber":"+16146359495"}'], ['a bare word', 'null-ish'], ['a number', '42']]) {
  reset();
  store.set(KEY, value);
  check(`${what} under the key shows nothing`, viewPendingPurchases([], ME, T0 + 5000), []);
  check(`and ${what} is removed`, store.has(KEY), false);
}
reset();
store.set(KEY, '{not json');
viewPendingPurchases([], null, T0 + 5000);
check('but not before anybody is known to be signed in', store.get(KEY), '{not json');

/* --- nothing is handed over because a note says so -------------------------- */
const arrived = { uuid: 'did-fax-0001', did_number: '+16146359495', user_uuid: null, is_fax_enabled: 1 };

reset();
plant([note({ assignTo: { uuid: 'u-grace', name: 'WHATEVER THE NOTE SAYS' } })]);
const offers = handOverOffers([arrived], ME, T0 + 5000);
check('an arrived line bought for somebody is an offer', offers.map((o) => [o.didNumber, o.assignToUuid, o.line.uuid]), [['+16146359495', 'u-grace', 'did-fax-0001']]);
/* The number that is SHOWN is the server's, not the note's spelling of it. */
plant([note({ didNumber: '+1 (614) 635-9495', assignTo: { uuid: 'u-grace', name: 'x' } })]);
check('the offer carries the number as the server lists it, beside the note\'s own',
  handOverOffers([arrived], ME, T0 + 5000).map((o) => [o.lineNumber, o.didNumber]), [['+16146359495', '+1 (614) 635-9495']]);
check('a line the server gives no number for is not an offer', handOverOffers([{ uuid: 'x', number: undefined, did_number: undefined, phone_number: '' }], ME, T0 + 5000), []);
plant([note({ assignTo: { uuid: 'u-grace', name: 'WHATEVER THE NOTE SAYS' } })]);
check('the offer never carries the name written in the note', JSON.stringify(offers).includes('WHATEVER'), false);
check('a line that has not arrived is not an offer', handOverOffers([], ME, T0 + 5000), []);
check('a line the person already holds is not an offer', handOverOffers([{ ...arrived, user_uuid: 'u-grace' }], ME, T0 + 5000), []);
check('a note with nobody to give it to is not an offer', (plant([note()]), handOverOffers([arrived], ME, T0 + 5000)), []);
check('a note for somebody else offers nothing, to anybody', (plant([note({ owner: OTHER_PERSON, assignTo: { uuid: 'u-grace', name: 'x' } })]), [handOverOffers([arrived], ME, T0 + 5000), store.has(KEY)]), [[], false]);
check('an expired note offers nothing', (plant([note({ assignTo: { uuid: 'u-grace', name: 'x' } })]), handOverOffers([arrived], ME, T0 + PENDING_RECORD_TTL_MS + 1)), []);

/* The arrival used to remove the note - and with it the question. An offer
   waits for its answer; an arrival with nothing to ask goes as before. */
reset();
plant([note({ assignTo: { uuid: 'u-grace', name: 'x' } }), note({ didNumber: '+13105550199' })]);
reconcilePendingPurchases([arrived, { did_number: '+13105550199' }], ME, T0 + 5000);
check('reconcile keeps the note that is still an offer, and drops the plain arrival', stored().map((p) => p.didNumber), ['+16146359495']);
check('and it is not shown as still being set up', viewPendingPurchases([arrived], ME, T0 + 5000), []);
reconcilePendingPurchases([{ ...arrived, user_uuid: 'u-grace' }], ME, T0 + 5000);
check('once the line is theirs the note goes', store.has(KEY), false);

/* What the page asks before it calls anything. The name is the one handed in -
   the server's - and the question says what will change. */
const question = handOverQuestion('+16146359495', 'Grace Hopper', null);
check('the question names the number and the person', [question.title, question.confirm], ['Give +16146359495 to Grace Hopper?', 'Give the line to Grace Hopper']);
check('and says what will change, and that nothing has yet',
  [question.text.includes("will arrive in Grace Hopper's Inbox"), question.text.includes('Nothing changes unless you confirm.'), question.text.includes('+16146359495')], [true, true, true]);
check('and who stops receiving them, when somebody holds the line now',
  handOverQuestion('+16146359495', 'Grace Hopper', 'Ada Lovelace').text.includes('Ada Lovelace will stop receiving them'), true);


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
rememberPendingPurchase({ didNumber: '+12125550100', startedAt: T0, isFax: true }, ME);
check('a purchase past the timeout gets the unconfirmed wording',
  viewPendingPurchases([], ME, T0 + PROVISIONING_TIMEOUT_MS + 60_000).map((row) => pendingPurchaseNotice(row).badge),
  ['Fax · Not confirmed']);
check('and one inside it gets the setting-up wording',
  viewPendingPurchases([], ME, T0 + 30_000).map((row) => pendingPurchaseNotice(row).badge),
  ['Fax · Setting up']);

check('agoWords: never "0 minutes"', agoWords(0), '1 minute ago');
check('agoWords: minutes', agoWords(11 * 60_000), '11 minutes ago');
check('agoWords: hours once minutes stop being readable', agoWords(5 * 3_600_000), '5 hours ago');
check('agoWords: days for a row left over the weekend', agoWords(3 * 86_400_000), '3 days ago');
check('agoWords: a nonsense duration does not print NaN', agoWords(Number.NaN), '1 minute ago');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
