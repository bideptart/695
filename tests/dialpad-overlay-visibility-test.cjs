/* The floating dialer away from /phone.
 *
 * Both faults the owner reported on 29 Sep 2026 are the first two tests here:
 *
 *   1. On /phone with NO call, move to another module -> the panel followed
 *      them around the app with nothing in it.
 *   2. On a call, move to another module -> they got the same generic mini
 *      panel instead of the micro call bar.
 *
 * The rest hold the lines that must not move while fixing those: a dialer the
 * user opened by hand stays open, a campaign dialer is never resized, and a
 * call ringing IN is left to the incoming alert.
 */

const { hasLiveCall, decideOverlay } = require('./dialpad-overlay-visibility.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

const leaving = (over) => ({
  isDialpadRoute: false,
  wasDialpadRoute: true,
  hasLiveCall: false,
  hadLiveCall: false,
  isCampaignDialer: false,
  ...over,
});

/* ---- fault 1: the panel followed people around with no call in it ---- */

is(
  'leaving /phone with no call closes the panel',
  decideOverlay(leaving({ hasLiveCall: false })),
  { open: false, size: null, reason: 'left-phone-with-no-call' },
);

/* ---- fault 2: a live call must become the micro bar, not a mini panel ---- */

is(
  'leaving /phone on a call gives the micro call bar',
  decideOverlay(leaving({ hasLiveCall: true, hadLiveCall: true })),
  { open: true, size: 'micro', reason: 'left-phone-with-a-call' },
);

/* ---- the lines that must not move ---- */

is(
  'a dialer opened by hand away from /phone is left alone',
  decideOverlay({
    isDialpadRoute: false,
    wasDialpadRoute: false,
    hasLiveCall: false,
    hadLiveCall: false,
    isCampaignDialer: false,
  }),
  { open: null, size: null, reason: 'no-change' },
);

is(
  'a campaign dialer is never opened, closed or resized by this rule',
  decideOverlay(leaving({ hasLiveCall: false, isCampaignDialer: true })),
  { open: null, size: null, reason: 'campaign-dialer-untouched' },
);

is(
  'a call ending away from /phone takes its bar with it',
  decideOverlay({
    isDialpadRoute: false,
    wasDialpadRoute: false,
    hasLiveCall: false,
    hadLiveCall: true,
    isCampaignDialer: false,
  }),
  { open: false, size: null, reason: 'call-ended-away-from-phone' },
);

is(
  'a call ending while still ON /phone changes nothing',
  decideOverlay({
    isDialpadRoute: true,
    wasDialpadRoute: true,
    hasLiveCall: false,
    hadLiveCall: true,
    isCampaignDialer: false,
  }),
  { open: null, size: null, reason: 'no-change' },
);

is(
  'arriving ON /phone changes nothing',
  decideOverlay({
    isDialpadRoute: true,
    wasDialpadRoute: false,
    hasLiveCall: true,
    hadLiveCall: true,
    isCampaignDialer: false,
  }),
  { open: null, size: null, reason: 'no-change' },
);

/* ---- what counts as being on a call ---- */

ok('no sessions at all is not a live call', hasLiveCall({}) === false);
ok('null sessions is not a live call', hasLiveCall(null) === false);

ok(
  'an outgoing call counts the moment it is placed, before it is answered',
  hasLiveCall({ a: { status: 'trying', direction: 'outgoing', hasAnswered: false } }) === true,
);

ok(
  'a call ringing IN is NOT a live call - that is the incoming alert, not a bar',
  hasLiveCall({ a: { status: 'incoming', direction: 'incoming', hasAnswered: false } }) === false,
);

ok(
  'an incoming call counts once it has been answered',
  hasLiveCall({ a: { status: 'confirmed', direction: 'incoming', hasAnswered: true } }) === true,
);

for (const status of ['ended', 'failed', 'missed', 'reject', 'rejected', 'terminated']) {
  ok(
    `a ${status} call is over, whatever its direction says`,
    hasLiveCall({ a: { status, direction: 'outgoing', hasAnswered: true } }) === false,
  );
}

ok(
  'one live call among finished ones still counts',
  hasLiveCall({
    a: { status: 'ended', direction: 'outgoing', hasAnswered: true },
    b: { status: 'confirmed', direction: 'incoming', hasAnswered: true },
  }) === true,
);

ok('a status in a different case is still read', hasLiveCall({ a: { status: 'ENDED', direction: 'outgoing' } }) === false);

console.log(`dialpad-overlay-visibility: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
