/* What a refused request is allowed to do to a session.
 *
 * Defect D-2. The console used to answer every 401 by clearing both storages
 * and reloading the page. One refused route therefore signed the administrator
 * out, lost the organisation they had selected, and threw away the toast that
 * was meant to explain it. These tests are the rules that replaced that.
 */
const P = require('./session-policy.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- 403 is a refusal, never a sign-out ---');
let d = P.decideFailure({ status: 403, url: 'admin/carrier/list' }, 'view carriers');
t('403 does not sign anybody out', d.kind === 'access-denied');
t('403 does not even ask the probe', d.kind !== 'probe-session');
t('the act is named', d.toast.includes('view carriers'));
t('the sentence is plain', d.toast.startsWith('You do not have access to'));
d = P.decideFailure({ status: 403, url: 'admin/rate/edit' }, null);
t('with no key it still refuses clearly', d.kind === 'access-denied' && d.toast === 'You do not have access to this.');

console.log('  --- 202 is neither a success nor an error ---');
d = P.decideSuccess(202, null);
t('202 is sent for approval', d.kind === 'pending-approval');
t('and it says so', d.toast.toLowerCase().includes('approval'));
t('the server may write its own wording', P.decideSuccess(202, 'Waiting for a second owner').toast === 'Waiting for a second owner');
t('200 is left alone', P.decideSuccess(200, 'Saved').kind === 'ignore');
t('201 is left alone', P.decideSuccess(201, null).kind === 'ignore');

console.log('  --- only the auth endpoints may end a session on their own ---');
/* Corrected against platform-api's source. A 401 from the sign-in handshake is
   usually a failed ATTEMPT - a wrong password, a rejected passcode - and the
   first pass here signed people out for a typo, which is defect D-2 wearing a
   different hat. Only a code that means the session itself is gone ends it. */
t('a failed sign-in does not sign anybody out',
  P.decideFailure({ status: 401, code: 'BAD_CREDENTIALS', url: 'admin/login' }).kind === 'error');
t('a wrong re-auth password does not either',
  P.decideFailure({ status: 401, code: 'BAD_CREDENTIALS', url: 'auth/reauth' }).kind === 'error');
t('a dead session on /auth/me ends it',
  P.decideFailure({ status: 401, code: 'SESSION_NOT_LIVE', url: '/api/platform/v1/auth/me' }).kind === 'sign-out');
t('an unlabelled 401 on /auth/me still ends it',
  P.decideFailure({ status: 401, url: '/api/platform/v1/auth/me' }).kind === 'sign-out');
t('401 on a data route does not', P.decideFailure({ status: 401, url: 'admin/call/list' }).kind === 'probe-session');
t('401 on the DNC list does not', P.decideFailure({ status: 401, url: 'admin/campaign/dnc/list' }).kind === 'probe-session');
/* A route whose name merely contains "login" is not the login route. */
t('a lookalike route is not an auth endpoint', P.isAuthEndpoint('admin/company/login-with-token/abc') === false);
t('a query string cannot disguise one', P.isAuthEndpoint('admin/call/list?from=admin/login') === false);
t('an absolute url is still read by its path', P.isAuthEndpoint('https://api.example.com/api/admin/login') === true);

console.log('  --- a live probe keeps the session ---');
d = P.decideAfterProbe('alive', { status: 401, url: 'admin/call/list' }, 'view call analytics');
t('a live session survives a 401 on a data route', d.kind === 'access-denied');
t('and is told why', d.toast.includes('view call analytics'));
d = P.decideAfterProbe('unknown', { status: 401, url: 'admin/call/list' }, null);
t('a probe that could not be reached keeps the session', d.kind === 'error');
t('and says the administrator is still signed in', d.toast.includes('still signed in'));
t('a dead probe ends it', P.decideAfterProbe('dead', { status: 401, url: 'admin/call/list' }).kind === 'sign-out');
t('with a reason worth reading', P.decideAfterProbe('dead', {}).notice === P.SIGN_OUT_NOTICE);

console.log('  --- five failures at once produce one probe and one sign-out ---');
/* The screen that showed this defect fires several list calls at once. Five
   sign-outs would have been five reloads racing each other. */
const concurrent = async (verdict) => {
  let probes = 0, signOuts = 0;
  const probe = P.makeSingleFlight(async () => { probes += 1; return verdict; });
  const signOut = P.makeOnce(() => { signOuts += 1; });
  await Promise.all([1, 2, 3, 4, 5].map(async () => {
    const first = P.decideFailure({ status: 401, url: 'admin/call/list' });
    if (first.kind !== 'probe-session') return;
    const settled = P.decideAfterProbe(await probe(), { status: 401, url: 'admin/call/list' });
    if (settled.kind === 'sign-out') signOut();
  }));
  return { probes, signOuts };
};

(async () => {
  let r = await concurrent('dead');
  t('five concurrent 401s ask once', r.probes === 1);
  t('and sign out once', r.signOuts === 1);
  r = await concurrent('alive');
  t('five concurrent 401s with a live session ask once', r.probes === 1);
  t('and sign out not at all', r.signOuts === 0);

  /* A later, separate failure must be able to ask again - the guard is for one
     moment, not for the life of the page. */
  let calls = 0;
  const again = P.makeSingleFlight(async () => { calls += 1; return 'alive'; });
  await again();
  await again();
  t('a later failure gets a fresh probe', calls === 2);

  console.log('  --- signing out keeps the place, not the credentials ---');
  const before = {
    'persist:root': '{"user":"..."}',
    organisation_uuid: 'org-1',
    organisation_name: 'MyCountryMobile',
    token: 'secret',
    some_cache: 'x',
  };
  const after = P.pruneOnSignOut(before);
  t('the selected organisation survives', after.organisation_uuid === 'org-1');
  t('its name survives with it', after.organisation_name === 'MyCountryMobile');
  t('the token does not', after.token === undefined);
  t('nor does anything else', Object.keys(after).length === 2);
  t('an empty store prunes to nothing', Object.keys(P.pruneOnSignOut({})).length === 0);

  console.log('  --- and remembers the page, safely ---');
  t('a page is remembered', P.safeReturnTo('/call-history', '?page=2') === '/call-history?page=2');
  t('the login page is not', P.safeReturnTo('/', '') === null);
  t('another site is not', P.safeReturnTo('https://evil.example.com/x') === null);
  t('a protocol-relative url is not', P.safeReturnTo('//evil.example.com/x') === null);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})();
