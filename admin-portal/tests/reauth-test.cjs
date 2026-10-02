/* Asking for the password again, and replaying the request once.
 *
 * Getting this wrong has two shapes, and both are bad. Replaying more than
 * once turns a refusal into a loop that hammers the service. Replaying after
 * somebody cancelled carries out an action they declined.
 */
const R = require('./reauth-gate.build.cjs');
const P = require('./session-policy.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- 403 REAUTH_REQUIRED is not a refusal and not a sign-out ---');
let d = P.decideFailure({ status: 403, code: 'REAUTH_REQUIRED', url: '/reports/export-pii' });
t('it asks for the password', d.kind === 'reauth-required');
t('it does not sign anybody out', d.kind !== 'sign-out');
t('it does not read as "you cannot do this"', d.kind !== 'access-denied');
t('an ordinary 403 still refuses',
  P.decideFailure({ status: 403, code: 'NO_GRANT_FOR_PERMISSION' }).kind === 'access-denied');

console.log('  --- a wrong password is an attempt, not a session ending ---');
/* platform-api answers 401 BAD_CREDENTIALS from /auth/reauth. Signing somebody
   out of a live session because they mistyped would be the old D-2 bug in a
   new place. */
t('a wrong re-auth password keeps the session',
  P.decideFailure({ status: 401, code: 'BAD_CREDENTIALS', url: '/auth/reauth' }).kind === 'error');
t('a rejected passcode keeps the session',
  P.decideFailure({ status: 401, code: 'MFA_CODE_REJECTED', url: '/auth/mfa/verify' }).kind === 'error');
t('a failed sign-in keeps you on the sign-in screen',
  P.decideFailure({ status: 401, code: 'BAD_CREDENTIALS', url: '/auth/login' }).kind === 'error');
t('too many attempts is an attempt too',
  P.decideFailure({ status: 401, code: 'TOO_MANY_ATTEMPTS', url: '/auth/login' }).kind === 'error');
t('a dead session on an auth route does sign out',
  P.decideFailure({ status: 401, code: 'SESSION_NOT_LIVE', url: '/auth/me' }).kind === 'sign-out');
t('a revoked session does too',
  P.decideFailure({ status: 401, code: 'SESSION_REVOKED', url: '/auth/me' }).kind === 'sign-out');
t('no token at all does too',
  P.decideFailure({ status: 401, code: 'NO_TOKEN', url: '/auth/me' }).kind === 'sign-out');
/* Even on a sign-in route, a dead-session code is the truth. */
t('a dead-session code wins over the route it came from',
  P.decideFailure({ status: 401, code: 'SESSION_NOT_LIVE', url: '/auth/reauth' }).kind === 'sign-out');
t('an unlabelled 401 on a data route still probes',
  P.decideFailure({ status: 401, url: '/invoices' }).kind === 'probe-session');

console.log('  --- replay exactly once ---');
t('a confirmed password replays', R.shouldReplay({ replays: 0 }, 'confirmed') === true);
t('a first-time request replays', R.shouldReplay(null, 'confirmed') === true);
t('a request already replayed does not go round again', R.shouldReplay({ replays: 1 }, 'confirmed') === false);
t('a cancelled prompt replays nothing', R.shouldReplay({ replays: 0 }, 'cancelled') === false);
t('a failed password replays nothing', R.shouldReplay({ replays: 0 }, 'failed') === false);
t('the counter goes up', R.afterReplay({ replays: 0 }).replays === 1);
t('and starts from nothing', R.afterReplay(null).replays === 1);

console.log('  --- the replay has a client to send the request through ---');
/* Defect D-PA9-2: apiFailure read config.mcmClient and nothing ever wrote it,
   so after a correct password the original request was dropped with no toast.
   Unit tests passed throughout, because the key was only read at run time. */
const fakeClient = { request: async () => 'sent again' };
t('a config carrying its client can be replayed', R.canReplay({ mcmClient: fakeClient }) === true);
t('and the client comes back', R.clientFor({ mcmClient: fakeClient }) === fakeClient);
t('a config without one cannot', R.canReplay({}) === false);
t('nor can nothing at all', R.canReplay(null) === false);
/* Something shaped wrongly is not a client either. */
t('a string is not a client', R.canReplay({ mcmClient: 'axios' }) === false);
t('an object with no request method is not a client', R.canReplay({ mcmClient: {} }) === false);

/* The part a unit test alone could not have caught: that the axios modules
   actually stamp the key. Read from source, with a control. */
const fs = require('fs');
const path = require('path');
const src = (rel) => fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');
const legacy = src('services/axios/apiInstance.tsx');
const platform = src('services/platform/client.ts');
const failure = src('services/session/apiFailure.ts');
t('the legacy client stamps itself twice, once per instance',
  (legacy.match(/mcmClient/g) || []).length === 2);
t('the platform client stamps itself', platform.includes('mcmClient'));
t('every axios.create has a matching stamp',
  (legacy.match(/axios\.create/g) || []).length === (legacy.match(/mcmClient/g) || []).length);
/* Control: the key the defect report used to show the asymmetry. mcmReplay was
   both written and read; mcmClient was only read. Both must now be written. */
t('the replay counter is still written and read',
  failure.includes('mcmReplay') && (failure.match(/mcmReplay/g) || []).length >= 2);
t('apiFailure no longer reads the key directly', !failure.includes('"mcmClient"'));

console.log('  --- one prompt, however many requests were refused ---');
(async () => {
  let opened = 0;
  let release;
  const prompt = R.makeReauthPrompt(() => {
    opened += 1;
    return new Promise((resolve) => { release = resolve; });
  });
  const waiting = [prompt(), prompt(), prompt(), prompt(), prompt()];
  t('five refused requests open one dialog', opened === 1);
  release('confirmed');
  const answers = await Promise.all(waiting);
  t('and all five get the same answer', answers.every((a) => a === 'confirmed'));

  /* A later refusal, after the first prompt closed, must be able to ask again. */
  const again = prompt();
  t('a later refusal opens it again', opened === 2);
  release('cancelled');
  t('and gets its own answer', (await again) === 'cancelled');

  console.log('  --- a cancelled prompt cancels everything waiting on it ---');
  let opened2 = 0;
  let release2;
  const prompt2 = R.makeReauthPrompt(() => {
    opened2 += 1;
    return new Promise((resolve) => { release2 = resolve; });
  });
  const three = [prompt2(), prompt2(), prompt2()];
  release2('cancelled');
  const outcomes = await Promise.all(three);
  t('one dialog was opened', opened2 === 1);
  t('nothing is replayed behind somebody who said no',
    outcomes.every((outcome) => R.shouldReplay({ replays: 0 }, outcome) === false));

  console.log('  --- ten minutes, and not a second past it ---');
  const now = Date.UTC(2026, 8, 21, 12, 0, 0);
  const at = (minutesAgo) => new Date(now - minutesAgo * 60 * 1000).toISOString();
  t('a password confirmed just now is fresh', R.reauthIsFresh(at(0), now) === true);
  t('five minutes ago is fresh', R.reauthIsFresh(at(5), now) === true);
  t('nine minutes ago is fresh', R.reauthIsFresh(at(9), now) === true);
  /* The safety margin: the console stops trusting it slightly before the
     service does, so it never sends a request that is about to be refused. */
  t('nine minutes fifty-nine is not', R.reauthIsFresh(at(9.99), now) === false);
  t('eleven minutes ago is not', R.reauthIsFresh(at(11), now) === false);
  t('never confirmed is not fresh', R.reauthIsFresh(null, now) === false);
  t('nonsense is not fresh', R.reauthIsFresh('not a date', now) === false);
  /* A stamp a few seconds ahead is the database's clock, not a forgery. */
  t('a stamp ten seconds ahead is still fresh',
    R.reauthIsFresh(new Date(now + 10 * 1000).toISOString(), now) === true);
  t('one five minutes ahead is not', R.reauthIsFresh(at(-5), now) === false);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})();
