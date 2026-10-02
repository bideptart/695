/* What must be gone from the page when a session ends (src/lib/session-end.ts).
 *
 * The signed-in screens are taken off the page by the guard round them
 * (auth/auth-provider.tsx, proved in the browser by
 * e2e/26-session-end-clears-the-page.spec.ts). This is the clean-up that runs
 * with it: the messages on screen, the requests in flight, the query cache and
 * what the portal stored for the person. Every step must run whatever the
 * step before it did.
 *
 * Run by the core gate against a fresh bundle.
 */
const { SESSION_ENDED_EVENT, SESSION_ENDED_NOTICE, cleanUpEndedSession, sessionHasEnded, markSessionEndNoticeUp, sessionEndNoticeIsUp } = require('./session-end.build.cjs');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

is('the event is the one the API clients and the idle timeout raise', SESSION_ENDED_EVENT, 'unauthorized-session');

/* ---- the mark on the window ------------------------------------------------- */
is('with no window there is no ended session', sessionHasEnded(), false);
global.window = {};
is('a window nobody has marked', sessionHasEnded(), false);
global.window.isSessionTerminated = true;
is('a marked window', sessionHasEnded(), true);
global.window.isSessionTerminated = 'yes';
is('only the mark itself counts', sessionHasEnded(), false);
delete global.window;

/* ---- whether the notice is up ---------------------------------------------- */
is('the notice is not up until it says so', sessionEndNoticeIsUp(), false);
markSessionEndNoticeUp();
is('and is from then on', sessionEndNoticeIsUp(), true);

/* ---- the clean-up ----------------------------------------------------------- */
{
  const ran = [];
  const failures = cleanUpEndedSession({
    dismissMessages: () => { ran.push('messages'); },
    cancelRequests: () => { ran.push('requests'); },
    clearCache: () => { ran.push('cache'); },
    forgetStorage: () => { ran.push('storage'); },
  });
  is('every step runs, messages first and storage last', ran, ['messages', 'requests', 'cache', 'storage']);
  is('and nothing is reported as failed', failures, []);
}
{
  /* A toast library that throws must not leave the cache full. */
  const ran = [];
  const failures = cleanUpEndedSession({
    dismissMessages: () => { throw new Error('no toast container'); },
    cancelRequests: () => { ran.push('requests'); },
    clearCache: () => { ran.push('cache'); },
    forgetStorage: () => { ran.push('storage'); },
  });
  is('a step that throws does not stop the ones after it', ran, ['requests', 'cache', 'storage']);
  is('and is named', failures, ['dismissMessages']);
}
{
  const ran = [];
  const failures = cleanUpEndedSession({
    dismissMessages: () => { ran.push('messages'); },
    cancelRequests: () => { throw new Error('boom'); },
    clearCache: () => { throw new Error('boom'); },
    forgetStorage: () => { ran.push('storage'); },
  });
  is('storage is forgotten even when the cache could not be cleared', ran, ['messages', 'storage']);
  is('both failures are named', failures, ['cancelRequests', 'clearCache']);
}

const main = async () => {
  /* Cancelling answers with a promise. One that rejects later must not become
     an unhandled rejection on a page that is being cleared. */
  let unhandled = false;
  const onUnhandled = () => { unhandled = true; };
  process.on('unhandledRejection', onUnhandled);
  const ran = [];
  const failures = cleanUpEndedSession({
    dismissMessages: () => {},
    cancelRequests: () => Promise.reject(new Error('cancelled too late')),
    clearCache: () => { ran.push('cache'); },
    forgetStorage: () => { ran.push('storage'); },
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  process.off('unhandledRejection', onUnhandled);
  is('a cancel that rejects later is not waited for', ran, ['cache', 'storage']);
  is('and is swallowed', [failures, unhandled], [[], false]);

  /* ---- the words -------------------------------------------------------------- */
  is('the notice says what happened and what to do', [SESSION_ENDED_NOTICE.title, SESSION_ENDED_NOTICE.button], ['Session Terminated', 'Okay']);
  is('and names nobody and nothing', /\d|@/.test(SESSION_ENDED_NOTICE.text), false);

  console.log(`session-end: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
};
main();
