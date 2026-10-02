/* What must be gone from the page when a session ends (src/lib/session-end.ts).
 *
 * The signed-in screens are taken off the page by the guard round them
 * (auth/auth-provider.tsx, proved in the browser by
 * e2e/27-session-end-clears-the-page.spec.ts). This is the clean-up that runs
 * with it: the messages on screen, the requests in flight, the query cache and
 * what the portal stored for the person. Every step must run whatever the
 * step before it did.
 *
 * Run by the core gate against a fresh bundle.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  SESSION_ENDED_EVENT,
  SESSION_ENDED_NOTICE,
  SESSION_TOKEN_KEY,
  cleanUpEndedSession,
  sessionHasEnded,
  markSessionEndNoticeUp,
  sessionEndNoticeIsUp,
  signOutHere,
  endSessionHere,
  dropSessionHere,
  forgetPersonAtSessionEnd,
  tabMustReloadFor,
} = require('./session-end.build.cjs');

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

/* ---- one rule for how a session leaves the browser --------------------------- */
/* A 401, the idle timeout and a sign-out from another device used to remove
   the token and leave everything else until "Okay" was pressed, where a second
   rule wiped storage - the remembered-device secret with it. Sign out had its
   own list, and leaving the renewal page removed four keys. They are three
   functions now, and they forget through the same keep list. */
const storageOf = (seed) => {
  const map = new Map(Object.entries(seed));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    keys: () => [...map.keys()].sort(),
  };
};
const browser = (local, session = {}) => {
  const events = [];
  global.CustomEvent = class { constructor(type) { this.type = type; } };
  global.window = {
    localStorage: storageOf(local),
    sessionStorage: storageOf(session),
    /* What is in storage at the moment each event is heard. */
    dispatchEvent: (event) => { events.push(`${event.type}|token:${global.window.localStorage.getItem('ucaas-public-token') ? 'yes' : 'no'}|keys:${global.window.localStorage.keys().join(',')}`); return true; },
  };
  return events;
};
const SIGNED_IN = {
  'ucaas-public-token': 'a.session.token',
  'floatchat.messenger.conversationListFilters': '{"inbox":"7"}',
  'mcm-directory-favourites': '["person:b"]',
  'ucaas-device-id': 'dev-1',
  'ucaas-device-secret': 'secret-1',
  'mcm-theme': 'dark',
};
const KEPT = ['mcm-theme', 'ucaas-device-id', 'ucaas-device-secret'];

{
  /* The names are utils.ts's own. */
  const utils = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'utils.ts'), 'utf8');
  is('the token key is the one the rest of the portal uses', [SESSION_TOKEN_KEY, /export const SESSION_NAME = 'ucaas-public-token';/.test(utils)], ['ucaas-public-token', true]);
  is('and so are the two flow flags', [/export const PLAN_PENDING_FLAG_KEY = 'ucaas-plan-pending';/.test(utils), /export const PAYMENT_REQUIRED_FLAG_KEY = 'ucaas-payment-required';/.test(utils)], [true, true]);
}
{
  /* A 401 / the idle timeout / a sign-out from another device. */
  const events = browser(SIGNED_IN, { mcm_chat_drafts_saved: '{"c":"half a message"}' });
  endSessionHere();
  is('a session that is ended is marked', sessionHasEnded(), true);
  is('its token and everything stored for the person go at that moment, not at Okay', global.window.localStorage.keys(), KEPT);
  is('the remembered-device secret is kept: there is one rule, and it keeps it', global.window.localStorage.getItem('ucaas-device-secret'), 'secret-1');
  is('session storage is emptied', global.window.sessionStorage.length, 0);
  is('whatever holds something in memory is told first, while the token is already gone; then the page is told the session ended, with storage already empty',
    events, ['mcm:person-forgotten|token:no|keys:floatchat.messenger.conversationListFilters,mcm-directory-favourites,mcm-theme,ucaas-device-id,ucaas-device-secret', `unauthorized-session|token:no|keys:${KEPT.join(',')}`]);
  endSessionHere();
  is('a second refusal raises the event again and removes nothing more', [events.filter((line) => line.startsWith('unauthorized-session')).length, global.window.localStorage.keys()], [2, KEPT]);
}
{
  /* A 401 answered to a browser that is not signed in: a sign-up form's draft,
     a wrong password. There is nobody to forget, and the visitor's sign-up
     must not be thrown away. */
  const events = browser({ 'mcm-theme': 'dark', other: 'x' }, { gs_flow_v1: '{"step":2}' });
  endSessionHere();
  is('with no session there is nothing to forget: storage is left alone', [global.window.localStorage.keys(), global.window.sessionStorage.getItem('gs_flow_v1')], [['mcm-theme', 'other'], '{"step":2}']);
  is('the event is still raised', events.map((line) => line.split('|')[0]), ['unauthorized-session']);
}
for (const [flag, name] of [['ucaas-payment-required', 'a sign-up payment'], ['ucaas-plan-pending', 'a plan renewal']]) {
  browser({ ...SIGNED_IN, [flag]: 'true' }, { gs_incomplete_signup: '{"email":"a@example.invalid"}' });
  endSessionHere();
  is(`in the middle of ${name} the token goes and the place in the flow is kept`,
    [global.window.localStorage.getItem('ucaas-public-token'), global.window.localStorage.getItem(flag), global.window.sessionStorage.getItem('gs_incomplete_signup') !== null, global.window.localStorage.getItem('floatchat.messenger.conversationListFilters') !== null],
    [null, 'true', true, true]);
  is('and the notice, if it comes up, forgets by the same rule', forgetPersonAtSessionEnd(), false);
}
{
  /* Sign out, and leaving the renewal page. No exception: the person is leaving. */
  const events = browser({ ...SIGNED_IN, 'ucaas-plan-pending': 'true' }, { 'ucaas-plan-pending-company-uuid': 'c-1', 'ucaas-renew-plan-from-app': '1' });
  signOutHere();
  is('signing out forgets everything, the renewal\'s own keys with it', [global.window.localStorage.keys(), global.window.sessionStorage.length], [KEPT, 0]);
  is('it is not marked as a session that was ended, and no notice is asked for', [events.map((line) => line.split('|')[0])], [['mcm:person-forgotten']]);
}
{
  /* The session could not be read any more. */
  browser(SIGNED_IN);
  dropSessionHere();
  is('a session that can no longer be read is forgotten the same way', global.window.localStorage.keys(), KEPT);
  browser({ 'mcm-theme': 'dark', other: 'x' });
  dropSessionHere();
  is('unless there was none', global.window.localStorage.keys(), ['mcm-theme', 'other']);
}
{
  /* None of them throws, with storage that does or with no browser. */
  global.window = { get localStorage() { throw new Error('blocked'); }, get sessionStorage() { throw new Error('blocked'); }, dispatchEvent: () => { throw new Error('no'); } };
  let threw = false;
  try { endSessionHere(); signOutHere(); dropSessionHere(); forgetPersonAtSessionEnd(); } catch { threw = true; }
  is('storage that throws does not', threw, false);
  delete global.window;
  try { endSessionHere(); signOutHere(); dropSessionHere(); } catch { threw = true; }
  is('nor does having no browser', threw, false);
  delete global.CustomEvent;
}

/* ---- everything that ends a session uses it ---------------------------------- */
{
  const read = (...parts) => fs.readFileSync(path.join(process.cwd(), 'src', ...parts), 'utf8');
  const enders = [
    ['services', 'api', 'axios.tsx'],
    ['services', 'api', 'inbox-axios.tsx'],
    ['lib', 'captain-api.ts'],
    ['hooks', 'use-idle-timeout.ts'],
    ['components', 'custom', 'header', 'index.tsx'],
  ];
  const without = enders.filter((parts) => !/endSessionHere\(\)/.test(read(...parts))).map((parts) => parts.join('/'));
  is('the three API clients, the idle timeout and the forced sign-out all end a session by the one function', without, []);
  /* Nobody ends one by hand any more: marking the window or raising the event
     themselves is how the token was removed with everything else left behind. */
  const byHand = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !full.endsWith(path.join('lib', 'session-end.ts'))) {
        const text = fs.readFileSync(full, 'utf8');
        if (/new CustomEvent\(\s*(['"`]unauthorized-session['"`]|SESSION_ENDED_EVENT)\s*\)/.test(text)) byHand.push(path.relative(process.cwd(), full));
      }
    }
  };
  walk(path.join(process.cwd(), 'src'));
  is('and nothing else raises the session-ended event by hand', byHand, []);
  is('leaving the renewal page is a sign-out by the same rule', /const clearRenewPlanState = \(\) => \{\s*signOutHere\(\);\s*\};/.test(read('pages', 'login', 'renew-plan.tsx')), true);
  is('Sign out is too', /endLocalSession\(signOutHere\)/.test(read('context', 'user-context.tsx')), true);
  is('the second wipe rule is gone', /clearSessionKeepingDevice\s*=/.test(read('lib', 'utils.ts')), false);
  /* The softphone lives above the signed-in screens and has to be stopped. */
  const dialpad = read('context', 'dialpad-context.tsx');
  is('the softphone is stopped when the session ends, and is not started again',
    [/addEventListener\(SESSION_ENDED_EVENT, onSessionEnded\)/.test(dialpad), /const onSessionEnded = \(\) => \{\s*if \(uaRef\.current\) disconnectSip\(\);/.test(dialpad), /if \(sessionEnded && !localStorage\.getItem\(SESSION_NAME\)\) \{\s*if \(uaRef\.current\) disconnectSip\(\);\s*return;/.test(dialpad)],
    [true, true, true]);
}

/* ---- the other tabs ---------------------------------------------------------- */
/* Storage is shared between tabs. A tab that holds a session reloads when the
   token it was using is no longer the one in storage. */
{
  const TOKEN = 'ucaas-public-token';
  const change = (key, oldValue, newValue) => ({ key, oldValue, newValue });
  is('another tab signed out: this one reloads', tabMustReloadFor(change(TOKEN, 'ada', null), 'ada'), true);
  is('another tab signed in as somebody else: this one reloads', tabMustReloadFor(change(TOKEN, 'ada', 'grace'), 'ada'), true);
  is('the same token written again is not a change', tabMustReloadFor(change(TOKEN, 'ada', 'ada'), 'ada'), false);
  is('another tab emptied storage whole: this one reloads, if it had a session', [tabMustReloadFor(change(null, null, null), 'ada'), tabMustReloadFor(change(null, null, null), '')], [true, false]);
  is('a tab with no session is left alone when one appears', [tabMustReloadFor(change(TOKEN, null, 'grace'), ''), tabMustReloadFor(change(TOKEN, null, 'grace'), null), tabMustReloadFor(change(TOKEN, '', 'grace'), undefined)], [false, false, false]);
  /* The tab that showed the Session Terminated notice: its own token is gone
     from storage, but it is still showing that it had one. */
  is('a tab whose session ended reloads when somebody signs in elsewhere', tabMustReloadFor(change(TOKEN, null, 'grace'), 'ada'), true);
  is('and not when the token that appears is its own back again', tabMustReloadFor(change(TOKEN, null, 'ada'), 'ada'), false);
  is('any other key is none of its business', [tabMustReloadFor(change('mcm-theme', 'light', 'dark'), 'ada'), tabMustReloadFor(change('ucaas-device-id', 'a', null), 'ada')], [false, false]);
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
