/* What a browser keeps when somebody signs out (src/lib/sign-out-storage.ts).
 *
 * Sign out used to remove the token and one other key, and leave everything
 * else the portal had stored for the person. The rule is now a keep list:
 * everything goes except what is named as belonging to the device. These check
 * the rule against a browser's storage as it really looks after a day's use,
 * and that the keep list has not grown past what the source still uses.
 *
 * Run by the core gate against a fresh bundle, from the repository root.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  KEPT_AT_SIGN_OUT,
  KEPT_PREFIXES_AT_SIGN_OUT,
  isKeptAtSignOut,
  forgetSignedInPerson,
  forgetsPersonWhenSessionIsLost,
  forgetSignedInPersonHere,
  forgetPersonInThisTab,
  mayKeepForSession,
  PERSON_FORGOTTEN_EVENT,
} = require('./sign-out-storage.build.cjs');

let passed = 0;
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}${detail ? `\n     ${detail}` : ''}`);
};

/* A Storage, as the browser gives it: keyed by position as well as by name. */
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

const PERSON = 'aaaaaaaa-0000-0000-0000-000000000001';

/* ---- a day's use, then sign out -------------------------------------------- */
{
  const local = storageOf({
    /* the person */
    'ucaas-public-token': 'a.session.token',
    dashboardType: 'call',
    'floatchat.messenger.conversationListFilters': '{"inbox":"7"}',
    [`mcm.notifications.hidden.${PERSON}`]: '["n1","n2"]',
    'mcm-directory-favourites': '["person:bbbb"]',
    'mcm-contact-labels': '[]',
    'mcm-admin-recent': '["/admin-settings/billing"]',
    'mcm.pendingNumberPurchases.v1': '[{"didNumber":"+12125550100"}]',
    [`mcm.faxCoverPage.v1:${PERSON}`]: 'on',
    'mcm.setup-guide.dismissed': '1759400000000',
    ai_chat_requests: '[]',
    host_name: 'Ada Lovelace',
    activeRecorderSessionId: 'rec-1',
    'mcm-voicemail-company': 'x',
    captain_faq_pending_12: '1759400000000',
    'mcm-idle-last-activity': '1759400000000',
    'mcm_sip_owner_v1:sip.example.invalid:1001': '{"tabId":"t"}',
    'mcm-video-join-prefs': '{"meetCode":"abc"}',
    'ucaas-plan-pending': 'true',
    'ucaas-payment-required': 'true',
    'something-a-later-screen-adds': 'x',
    /* the device */
    'ucaas-device-id': 'dev-1',
    'ucaas-device-secret': 'secret-1',
    'ucaas-remember-device': '1',
    'mcm-theme': 'dark',
    org_uuid: 'org-1',
    'mcm-site-info:695.example.invalid': '{"name":"Site"}',
    mcm_chat_sidebar_width_v2: '320',
    mcm_contact_panel_width: '360',
    unified_webrtc_audio_devices_v1: '{}',
    mcm_sip_browser_contact_v1: 'abcdefgh',
    signup_v2: 'on',
    'fax695TestRun.v1': '{"r":{}}',
  });
  const session = storageOf({ welcomePopup: 'true', gs_flow_v1: '{}', 'floatchat.draft': 'half a message', mcm_sip_owner_tab_v1: 't' });

  const removed = forgetSignedInPerson(local, session);

  check('what is left is the device\'s, and nothing else', JSON.stringify(local.keys()) === JSON.stringify([
    'fax695TestRun.v1',
    'mcm-site-info:695.example.invalid',
    'mcm-theme',
    'mcm_chat_sidebar_width_v2',
    'mcm_contact_panel_width',
    'mcm_sip_browser_contact_v1',
    'org_uuid',
    'signup_v2',
    'ucaas-device-id',
    'ucaas-device-secret',
    'ucaas-remember-device',
    'unified_webrtc_audio_devices_v1',
  ].sort()), local.keys().join(', '));
  check('the session token is gone', local.getItem('ucaas-public-token') === null);
  check('a key no rule was written for is gone too', local.getItem('something-a-later-screen-adds') === null);
  check('every key was visited, none skipped by the removing', removed.length === 21, `${removed.length} removed`);
  check('session storage is emptied whole', session.length === 0, session.keys().join(', '));
}

/* ---- it never stops a sign-out --------------------------------------------- */
{
  const throwing = { get length() { throw new Error('blocked'); }, key: () => null, removeItem: () => {} };
  let threw = false;
  let removed;
  try { removed = forgetSignedInPerson(throwing, throwing); } catch { threw = true; }
  check('storage that throws does not', !threw && Array.isArray(removed) && removed.length === 0);
  check('no storage at all is fine', forgetSignedInPerson(null, undefined).length === 0);
  const half = storageOf({ a: '1', 'mcm-theme': 'dark' });
  forgetSignedInPerson(half, throwing);
  check('one store failing does not spare the other', half.getItem('a') === null && half.getItem('mcm-theme') === 'dark');
}

/* ---- the keep list is exact ------------------------------------------------ */
check('a prefix keeps only what begins with it', isKeptAtSignOut('mcm-site-info:x') && !isKeptAtSignOut('x-mcm-site-info:') && !isKeptAtSignOut('mcm-site-info'));
check('a name keeps only itself', isKeptAtSignOut('mcm-theme') && !isKeptAtSignOut('mcm-theme-2') && !isKeptAtSignOut('MCM-THEME'));
check('the token is never on the list', !isKeptAtSignOut('ucaas-public-token'));
check('every kept key says why', [...KEPT_AT_SIGN_OUT, ...KEPT_PREFIXES_AT_SIGN_OUT].every((kept) => kept.key && String(kept.why || '').length > 10));

/* The list must not outlive the code: a key nothing writes any more is a key
   nobody is watching. Each one is looked for, as written, under src/. */
{
  const root = process.cwd();
  const sources = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      /* Not the fax test run's built page either: it NAMES every kept key for
         the tester to look for after signing out, which is not a use of one. */
      else if (/\.(ts|tsx|js|html)$/.test(entry.name) && !full.endsWith(path.join('lib', 'sign-out-storage.ts')) && !full.endsWith(path.join('fax-test-run', 'page.generated.html'))) sources.push(full);
    }
  };
  walk(path.join(root, 'src'));
  walk(path.join(root, 'scripts', 'fax-test-run'));
  const text = sources.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  const unused = [...KEPT_AT_SIGN_OUT, ...KEPT_PREFIXES_AT_SIGN_OUT].map((kept) => kept.key).filter((key) => !text.includes(key));
  check('every kept key is one the portal still uses', unused.length === 0, unused.join(', '));
}

/* ---- what is held in memory goes first ------------------------------------- */
/* The Messenger held unsent drafts in memory and wrote them back into session
   storage as the page was left - after sign-out had emptied it. So whatever
   holds something is told to drop it BEFORE storage is emptied, and may not
   write once there is no session. */
{
  const local = storageOf({ 'ucaas-public-token': 't', 'mcm-theme': 'dark', other: 'x' });
  const session = storageOf({ mcm_chat_drafts_saved: '{"c_main":{"message":"half a message"}}' });
  const order = [];
  const heard = [];
  global.CustomEvent = class { constructor(type) { this.type = type; } };
  global.window = {
    localStorage: local,
    sessionStorage: session,
    dispatchEvent: (event) => { heard.push(event.type); order.push(`event:${session.length}`); return true; },
  };
  const removed = forgetSignedInPersonHere();
  order.push(`after:${session.length}`);
  check('the holders are told once, by name', JSON.stringify(heard) === JSON.stringify([PERSON_FORGOTTEN_EVENT]) && PERSON_FORGOTTEN_EVENT === 'mcm:person-forgotten');
  check('and are told BEFORE storage is emptied', JSON.stringify(order) === JSON.stringify(['event:1', 'after:0']), order.join(', '));
  check('then storage is emptied by the same rule', session.length === 0 && local.getItem('mcm-theme') === 'dark' && local.getItem('other') === null && removed.includes('other'));

  /* A listener that throws must not keep the storage. */
  const again = storageOf({ other: 'x' });
  global.window = { localStorage: again, sessionStorage: storageOf({ d: '1' }), dispatchEvent: () => { throw new Error('a holder failed'); } };
  let threw = false;
  try { forgetSignedInPersonHere(); } catch { threw = true; }
  check('a holder that throws does not stop the forgetting', !threw && again.getItem('other') === null && global.window.sessionStorage.length === 0);
  delete global.window;
  check('with no browser at all it does nothing, and does not throw', forgetSignedInPersonHere().length === 0);
  delete global.CustomEvent;
}
/* ---- a tab that hears its session is gone from another tab ------------------- */
/* Session storage is the tab's own and survives a reload; local storage is
   shared and is, by then, the other tab's. So this tab forgets what it holds
   in memory and its own session storage - and leaves local storage alone. */
{
  const local = storageOf({ 'ucaas-public-token': 'the.next.persons.token', 'floatchat.messenger.conversationListFilters': '{"theirs":1}', 'mcm-theme': 'dark' });
  const session = storageOf({ mcm_chat_drafts_saved: '{"c_main":{"message":"half a message"}}', mcm_chat_drafts_editing: '{}', welcomePopup: 'true' });
  const order = [];
  global.CustomEvent = class { constructor(type) { this.type = type; } };
  global.window = { localStorage: local, sessionStorage: session, dispatchEvent: (event) => { order.push(`${event.type}:${session.length}`); return true; } };
  forgetPersonInThisTab();
  check('this tab\'s session storage is emptied, drafts and all', session.length === 0, session.keys().join(', '));
  check('whatever holds something in memory was told first', JSON.stringify(order) === JSON.stringify([`${PERSON_FORGOTTEN_EVENT}:3`]), order.join(', '));
  check('local storage is not touched: it may already be the next person\'s', JSON.stringify(local.keys()) === JSON.stringify(['floatchat.messenger.conversationListFilters', 'mcm-theme', 'ucaas-public-token']) && local.getItem('ucaas-public-token') === 'the.next.persons.token', local.keys().join(', '));
  global.window = { get sessionStorage() { throw new Error('blocked'); }, dispatchEvent: () => { throw new Error('no'); } };
  let threw = false;
  try { forgetPersonInThisTab(); } catch { threw = true; }
  check('it does not throw when storage does', !threw);
  delete global.window;
  delete global.CustomEvent;
  try { forgetPersonInThisTab(); } catch { threw = true; }
  check('nor with no browser', !threw);
}

check('something may be kept only while there is a session', mayKeepForSession('a.session.token') === true);
check('and not without one', [mayKeepForSession(null), mayKeepForSession(undefined), mayKeepForSession(''), mayKeepForSession('   '), mayKeepForSession(0)].every((kept) => kept === false));

/* ---- nothing writes the person back after the wipe --------------------------- */
/* The softphone marks which tab owns the line under a key that names the
   person's extension, on a two-second heartbeat. It wrote that key back within
   two seconds of the wipe. It does not write once the session is over. */
{
  const dialpad = fs.readFileSync(path.join(process.cwd(), 'src', 'context', 'dialpad-context.tsx'), 'utf8').replace(/\r\n/g, '\n');
  const writer = dialpad.slice(dialpad.indexOf('const writeOwnership = () => {'), dialpad.indexOf('const claimOwnership = () => {'));
  const code = writer.replace(/\/\*[\s\S]*?\*\//g, '');
  check('the tab-owner heartbeat is found', writer.length > 0 && /window\.localStorage\.setItem\(ownerKey/.test(code));
  check('it writes nothing once the session is over, or with no session', /^const writeOwnership = \(\) => \{\s*if \(sessionIsOverHere\(\) \|\| !localStorage\.getItem\(SESSION_NAME\)\) return;/.test(code), code.slice(0, 140));
  const writes = [...dialpad.matchAll(/localStorage\.setItem\(ownerKey/g)].length;
  check('and it is the only place that key is written', writes === 1, `${writes} writes`);
  check('the key is not one the browser keeps at sign-out', !isKeptAtSignOut('mcm_sip_owner_v1:sip.example.invalid:1001'));
}

/* ---- a session that stopped working ---------------------------------------- */
check('a lost session forgets the person', forgetsPersonWhenSessionIsLost({ paymentRequired: false, planPending: false }) === true);
check('but not in the middle of a sign-up payment', forgetsPersonWhenSessionIsLost({ paymentRequired: true, planPending: false }) === false);
check('nor in the middle of a plan renewal', forgetsPersonWhenSessionIsLost({ paymentRequired: false, planPending: true }) === false);

console.log(`sign-out-storage: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
