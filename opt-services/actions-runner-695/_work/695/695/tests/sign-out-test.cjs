/* Proves that signing out tells the server, and that nothing the server does
 * can stop somebody leaving.
 *
 * The session lives on the server; the token in the browser is only proof of
 * it. So sign-out has two halves and both are checked here:
 *
 *   the request is the one POST /api/logout accepts for ending THIS session -
 *   type "single", the person, and this session's own row - and never a wider
 *   one that would sign their phone out as well;
 *
 *   the wait for it is bounded. A slow server, a failing one, one that throws:
 *   every case comes back, and comes back in time.
 *
 * The request itself is a fake handed in, which is the point of keeping the
 * rule out of the component: it runs here with no browser and no API.
 */

const { SIGN_OUT_WAIT_MS, signOutBody, tellServerSignedOut } = require('./sign-out.build.cjs');

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
};

/* The shape /api/user/info gives the portal: the person's uuid at the top, and
   `device_token` holding the uuid of the session row this token belongs to. */
const ME = { uuid: 'user-1', device_token: 'session-9', user_info: { uuid: 'user-1' } };

const main = async () => {
  /* --- the request --- */
  check('the body ends this session and names the person',
    signOutBody(ME),
    { type: 'single', user_uuid: 'user-1', device_securities: ['session-9'] });
  check('the person can be read from user_info when the top level has not arrived',
    signOutBody({ user_info: { uuid: 'user-2' }, device_token: 'session-3' }),
    { type: 'single', user_uuid: 'user-2', device_securities: ['session-3'] });
  check('stray whitespace is not sent',
    signOutBody({ uuid: ' user-1 ', device_token: ' session-9 ' }),
    { type: 'single', user_uuid: 'user-1', device_securities: ['session-9'] });

  /* The validator wants at least one session for "single", and the only wider
     requests are "all" and "except_himself" - neither is what Sign out means. */
  check('no session id: nothing is sent rather than something wider', signOutBody({ uuid: 'user-1' }), null);
  check('no person: nothing is sent', signOutBody({ device_token: 'session-9' }), null);
  check('nobody signed in: nothing is sent', signOutBody(undefined), null);
  check('a blank session id is not a session id', signOutBody({ uuid: 'user-1', device_token: '  ' }), null);

  /* --- told --- */
  const sent = [];
  check('the server answering is "told"',
    await tellServerSignedOut(ME, async (body) => { sent.push(body); return { ok: true }; }),
    'told');
  check('exactly one request, with the body above',
    sent,
    [{ type: 'single', user_uuid: 'user-1', device_securities: ['session-9'] }]);

  /* --- every way it can go wrong still comes back --- */
  check('a refusal comes back as "refused", not as an exception',
    await tellServerSignedOut(ME, async () => { throw new Error('403'); }),
    'refused');
  check('a request that throws before it starts is a refusal too',
    await tellServerSignedOut(ME, () => { throw new Error('no network stack'); }),
    'refused');

  let asked = 0;
  check('with no session to name, nothing is sent at all',
    await tellServerSignedOut({ uuid: 'user-1' }, async () => { asked += 1; }),
    'no-session');
  check('and the request really was not made', asked, 0);

  /* The one that matters most: a server that never answers. */
  const started = Date.now();
  const never = new Promise(() => {});
  check('a server that never answers is given up on', await tellServerSignedOut(ME, () => never, 40), 'timed-out');
  const waited = Date.now() - started;
  check('and given up on at the bound, not later', waited >= 35 && waited < 1000, true);

  /* A late answer must not turn into a late exception once nobody is waiting. */
  let lateRejection = false;
  const onUnhandled = () => { lateRejection = true; };
  process.on('unhandledRejection', onUnhandled);
  const slowFailure = new Promise((_, reject) => setTimeout(() => reject(new Error('late 500')), 60));
  check('a request that fails after the wait has already been abandoned',
    await tellServerSignedOut(ME, () => slowFailure, 20),
    'timed-out');
  await new Promise((resolve) => setTimeout(resolve, 120));
  process.off('unhandledRejection', onUnhandled);
  check('its late failure is swallowed, not thrown at the page', lateRejection, false);

  check('a fast answer is not held up by the bound',
    await tellServerSignedOut(ME, async () => ({}), 60_000),
    'told');

  check('the default bound is short enough to sit through and long enough for a slow link',
    SIGN_OUT_WAIT_MS >= 2000 && SIGN_OUT_WAIT_MS <= 6000, true);

  /* ---- the Security page: your own sessions, and nobody else's ------------- */
  /* `POST /api/logout` is about the caller's own sessions. The page that sends
     its other two kinds lists devices, and an administrator's list can hold
     other people's: the person a request names used to be read off the row
     that was pressed. It is the signed-in person, always. */
  const { ownLogoutBody } = require('./sign-out.build.cjs');
  const MINE = { uuid: 'session-1', user_uuid: 'user-1' };
  const THEIRS = { uuid: 'session-9', user_uuid: 'user-9' };
  const SELF = { uuid: 'user-1', device_token: 'session-0' };

  check('one of my own sessions', ownLogoutBody('single', SELF, MINE), { type: 'single', user_uuid: 'user-1', device_securities: ['session-1'] });
  check('somebody else\'s session is not sent at all', ownLogoutBody('single', SELF, THEIRS), null);
  check('a row with no owner on it is sent under my own id, never another', ownLogoutBody('single', SELF, { uuid: 'session-2' }), { type: 'single', user_uuid: 'user-1', device_securities: ['session-2'] });
  check('"single" with no session is nothing to send', [ownLogoutBody('single', SELF, {}), ownLogoutBody('single', SELF)], [null, null]);
  check('everywhere names me', ownLogoutBody('all', SELF), { type: 'all', user_uuid: 'user-1', device_securities: [] });
  check('everywhere else names me', ownLogoutBody('except_himself', SELF), { type: 'except_himself', user_uuid: 'user-1', device_securities: [] });
  check('a row passed to "all" cannot change who is named', ownLogoutBody('all', SELF, THEIRS), { type: 'all', user_uuid: 'user-1', device_securities: [] });
  check('with nobody signed in nothing is sent, whatever was pressed',
    [ownLogoutBody('single', null, THEIRS), ownLogoutBody('all', {}), ownLogoutBody('except_himself', undefined, MINE)], [null, null, null]);
  check('the id is read where the session keeps it', ownLogoutBody('all', { user_info: { uuid: 'user-1' } }).user_uuid, 'user-1');
  check('an unknown kind is not sent', ownLogoutBody('everyone', SELF), null);
  {
    /* No shape this can produce carries an id other than the caller's. */
    const kinds = ['single', 'all', 'except_himself'];
    const rows = [MINE, THEIRS, { uuid: 'x' }, { user_uuid: 'user-9' }, {}, undefined];
    const named = kinds.flatMap((kind) => rows.map((row) => ownLogoutBody(kind, SELF, row))).filter(Boolean).map((body) => body.user_uuid);
    check('whatever is pressed, the only person ever named is the one signed in', [...new Set(named)], ['user-1']);
  }

  console.log(`sign-out: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
};

main();
