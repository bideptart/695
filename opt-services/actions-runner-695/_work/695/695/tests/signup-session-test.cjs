/* The set-up session's decisions, without a server.
 *   npx esbuild src/lib/signup-session.ts --format=cjs --outfile=tests/signup-session.build.cjs
 *   node tests/signup-session-test.cjs */
const s = require('./signup-session.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (payload) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.sig`;
const NOW = 1_800_000_000_000; /* a fixed "now", ms */
const sec = Math.floor(NOW / 1000);
const live = jwt({ uuid: 'u', purpose: 'signup', iat: sec, exp: sec + 7200 });
const dead = jwt({ uuid: 'u', purpose: 'signup', iat: sec - 8000, exp: sec - 800 });
const noExp = jwt({ uuid: 'u' });

console.log('  --- reading the token ---');
t('claims come back, signature untouched', s.decodeTokenPayload(live).purpose === 'signup' && s.decodeTokenPayload(live).uuid === 'u');
t('junk is null', s.decodeTokenPayload('') === null && s.decodeTokenPayload('a.b') === null && s.decodeTokenPayload('a.!!.c') === null && s.decodeTokenPayload(null) === null && s.decodeTokenPayload(42) === null);
t('expiry in ms, or null when the token does not say', s.tokenExpiresAt(live) === (sec + 7200) * 1000 && s.tokenExpiresAt(noExp) === null && s.tokenExpiresAt('x') === null);
t('expired only when the token says so and the time has passed', s.tokenExpired(dead, NOW) === true && s.tokenExpired(live, NOW) === false && s.tokenExpired(noExp, NOW) === false && s.tokenExpired(live, NOW + 7200 * 1000) === true);
t('state: none, live, expired', s.setupSessionState('', NOW) === 'none' && s.setupSessionState(null, NOW) === 'none' && s.setupSessionState(live, NOW) === 'live' && s.setupSessionState(dead, NOW) === 'expired');
t('ms until expiry, floored at zero, null when unknown', s.msUntilExpiry(live, NOW) === 7200 * 1000 && s.msUntilExpiry(dead, NOW) === 0 && s.msUntilExpiry(noExp, NOW) === null);
t('two hours is the contract', s.SIGNUP_SESSION_MAX_AGE_MS === 2 * 60 * 60 * 1000 && s.SIGNUP_SESSION_EXPIRED_CODE === 'SIGNUP_SESSION_EXPIRED');

console.log('  --- what the server said ---');
const err = (status, data) => ({ response: { status, data } });
t('401 with the code is the expired session', s.isSignupSessionExpiredError(err(401, { code: 'SIGNUP_SESSION_EXPIRED', message: 'x' })) === true);
t('the code may sit under error too', s.isSignupSessionExpiredError(err(401, { error: { code: 'SIGNUP_SESSION_EXPIRED' } })) === true);
t('a plain 401 is not it', s.isSignupSessionExpiredError(err(401, { message: 'Invalid token' })) === false && s.isSignupSessionExpiredError(err(401, { code: 'SIGNUP_TOKEN_REQUIRED' })) === false);
t('the code with another status is not it', s.isSignupSessionExpiredError(err(403, { code: 'SIGNUP_SESSION_EXPIRED' })) === false && s.isSignupSessionExpiredError(err(0, {})) === false);
t('no response at all is not it', s.isSignupSessionExpiredError(null) === false && s.isSignupSessionExpiredError({}) === false && s.isSignupSessionExpiredError(new Error('Network Error')) === false);

console.log('  --- carrying on after a reload ---');
const fresh = { savedAt: NOW - 60 * 1000, result: { token: live } };
t('a fresh flow with a live token is resumed', s.savedFlowUsable(fresh, NOW) === true && s.usableSavedFlow(fresh, NOW) === fresh);
t('older than two hours is dropped, even without a token', s.savedFlowUsable({ savedAt: NOW - s.SIGNUP_SESSION_MAX_AGE_MS - 1 }, NOW) === false && s.savedFlowUsable({ savedAt: NOW - s.SIGNUP_SESSION_MAX_AGE_MS + 1000 }, NOW) === true);
t('a flow whose token has expired is dropped', s.savedFlowUsable({ savedAt: NOW - 1000, result: { token: dead } }, NOW) === false && s.usableSavedFlow({ savedAt: NOW - 1000, result: { token: dead } }, NOW) === null);
t('a flow before the sign-up answered (no token) is kept while young', s.savedFlowUsable({ savedAt: NOW - 1000, result: null }, NOW) === true);
t('junk is dropped', s.savedFlowUsable(null, NOW) === false && s.savedFlowUsable({}, NOW) === false && s.savedFlowUsable({ savedAt: 'x' }, NOW) === false && s.usableSavedFlow(undefined, NOW) === null);

console.log('  --- words ---');
t('the expired screen says what happened and what to do', s.SIGNUP_SESSION_EXPIRED_TEXT.title === 'Your set-up session has expired' && s.SIGNUP_SESSION_EXPIRED_TEXT.button === 'Log in' && /Numbers/.test(s.SIGNUP_SESSION_EXPIRED_TEXT.body));

console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
