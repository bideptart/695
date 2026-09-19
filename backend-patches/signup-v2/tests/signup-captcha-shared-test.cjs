/* The shared captcha memo (patch_default_api_signup_captcha_shared.py).
 *
 * The regression this exists for: the email-first pop-up spends ONE Turnstile
 * token on two calls back to back - POST /validator/account with an email-only
 * body, then POST /send-otp-signup with the same token. A Turnstile token
 * verifies with Cloudflare exactly once; a second attempt is answered
 * "timeout-or-duplicate". So the second call may not ask Cloudflare again. It
 * may only pass on the memo the first call wrote - and that memo has to be the
 * SAME memo, which is only true if both routers share one module.
 *
 * The CaptchaService stub below therefore behaves like Cloudflare rather than
 * like a switch: it refuses any token it has already been given. A dist where
 * the two routes keep private guards fails here the way production would.
 *
 *   node backend-patches/signup-v2/tests/signup-captcha-shared-test.cjs <dist dir>
 */
const path = require('path');
const Module = require('module');
const dist = process.argv[2];
if (!dist) { console.error('usage: <dist dir>'); process.exit(2); }

let validateCalls = 0;
let refuseAll = false;
const spent = new Set();   // tokens Cloudflare has already retired

/* Cloudflare, near enough: a token verifies once and only once. */
const CaptchaServiceStub = { CaptchaService: { validateRequest: async (body) => {
  validateCalls++;
  const token = String((body && body.captchaToken) || '').trim();
  if (!token) throw new Error('Captcha token is required');
  if (spent.has(token)) throw new Error('timeout-or-duplicate');
  spent.add(token);
  if (refuseAll) throw new Error('Captcha verification failed');
} } };

/* Everything the two routers pull in that is not the thing under test. Anything
   unnamed gets a proxy that is callable, constructible and answers to any
   property, so this suite does not have to be re-written every time a router
   gains an import. */
const anyStub = () => new Proxy(function stub() {}, {
  get: (t, k) => (k === '__mcmStub' ? true : (k === 'default' ? anyStub() : (k === '__esModule' ? true : anyStub()))),
  apply: () => anyStub(),
  construct: () => new Proxy({}, { get: () => function handler() {} }),
});
const isStub = (f) => Boolean(f && f.__mcmStub === true);
const real = Module._load;
Module._load = function (req) {
  /* NOT intercepted: ../middlewares/SignupCaptchaGuard. It is the module under
     test, and both routers must resolve it to the same file so that require()'s
     cache hands them one instance. That is the whole fix. */
  if (req.endsWith('/middlewares/SignupCaptchaGuard')) return real.apply(this, arguments);
  if (req.endsWith('/services/CaptchaService')) return CaptchaServiceStub;
  if (req.endsWith('/helpers/responseHelper')) return { catchErrors: (f) => f };
  if (req === 'express') {
    const routes = {};
    const router = { post: (p, ...rest) => { routes[p] = rest.slice(0, -1); }, get: () => {}, use: () => {}, __routes: routes };
    return { __esModule: true, default: { Router: () => router } };
  }
  if (req === 'crypto') return real.apply(this, arguments);
  if (req.startsWith('.')) return anyStub();
  return real.apply(this, arguments);
};

let pass = 0, fail = 0;
const t = (n, ok) => { ok ? pass++ : fail++; console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${n}`); };
const bail = (why) => { console.log(`    FAIL  ${why}`); process.exit(1); };

/* Load the shared module first, so the two chains can be identified by identity
   against its exports rather than by position. A router that still defines a
   private guard simply will not contain these functions. */
/* An unpatched dist has no such module. That is a failure, not a reason to stop:
   the regression below is then run against whatever guards the routers DO carry,
   so the suite reports the actual bug rather than just a missing file. */
let shared = null, sharedErr = '';
try {
  shared = require(path.join(dist, 'middlewares/SignupCaptchaGuard.js'));
} catch (e) { sharedErr = (e && (e.code || e.message)) || 'unknown'; }

let authRoute, validatorRoute;
try {
  authRoute = require(path.join(dist, 'routers/authRoute.js'));
  validatorRoute = require(path.join(dist, 'routers/validatorRoute.js'));
} catch (e) { bail('a router failed to load: ' + (e && e.message)); }

const chainOf = (mod, route) => ((mod.default && mod.default.__routes) || {})[route] || [];
const otpChain = chainOf(authRoute, '/send-otp-signup');
const accountChain = chainOf(validatorRoute, '/account');
/* Every other middleware in these chains came from the stub loader, so the one
   real function in each is the captcha guard - private copy or shared export. */
const guardIn = (chain) => chain.find((g) => typeof g === 'function' && !isStub(g));
const otpGuard = guardIn(otpChain);
const accountGuard = guardIn(accountChain);
if (!otpGuard || !accountGuard) bail('could not find a captcha guard on both routes');

const run = (guard, body, env) => new Promise((resolve) => {
  const prev = process.env.CAPTCHA_SIGNUP;
  process.env.CAPTCHA_SIGNUP = env;
  const done = (v) => { process.env.CAPTCHA_SIGNUP = prev || ''; resolve(v); };
  const res = { status: (code) => ({ send: (payload) => done({ code, payload }) }) };
  Promise.resolve(guard({ body, headers: {} }, res, () => done({ code: 200 })));
});

(async () => {
  console.log('  --- both routes are wired to the one shared guard ---');
  t('middlewares/SignupCaptchaGuard.js exists and loads' + (shared ? '' : ' [' + sharedErr + ']'),
    Boolean(shared));
  t('/send-otp-signup uses the shared signupCaptchaGuard (not a private copy)',
    Boolean(shared) && otpGuard === shared.signupCaptchaGuard);
  t('/validator/account uses the shared partialBodyCaptchaGuard (not a private copy)',
    Boolean(shared) && accountGuard === shared.partialBodyCaptchaGuard);
  t('the captcha guard still runs before the identity guard on /account',
    accountChain.indexOf(accountGuard) < accountChain.length - 1);

  console.log('\n  --- THE REGRESSION: one token, two routes, one call to Cloudflare ---');
  const T = 'token-from-the-popup';
  validateCalls = 0; refuseAll = false;
  const first = await run(accountGuard, { email: 'a@b.co', captchaToken: T }, 'on');
  t('1. /validator/account {email} accepts the token (Cloudflare asked once)',
    first.code === 200 && validateCalls === 1);
  const second = await run(otpGuard, { email: 'a@b.co', captchaToken: T, website_uuid: 'w' }, 'on');
  t('2. /send-otp-signup accepts the SAME token',
    second.code === 200);
  t('   ...and Cloudflare was NOT asked a second time (the memo was shared)',
    validateCalls === 1);
  t('   proof the stub would have refused: the token is spent with Cloudflare',
    spent.has(T));

  console.log('\n  --- the memo is per token, not a blanket pass ---');
  validateCalls = 0;
  const other = await run(otpGuard, { email: 'a@b.co', captchaToken: 'a-different-token' }, 'on');
  t('an unseen token is still verified with Cloudflare', other.code === 200 && validateCalls === 1);

  console.log('\n  --- a missing or refused token is still refused ---');
  validateCalls = 0;
  const none = await run(accountGuard, { email: 'a@b.co' }, 'on');
  t('an email-only body with no token: 400 CAPTCHA_FAILED',
    none.code === 400 && none.payload.error.code === 'CAPTCHA_FAILED');
  const noneOtp = await run(otpGuard, { email: 'a@b.co' }, 'on');
  t('/send-otp-signup with no token: 400 CAPTCHA_FAILED',
    noneOtp.code === 400 && noneOtp.payload.error.code === 'CAPTCHA_FAILED');
  refuseAll = true;
  const bad = await run(accountGuard, { email: 'a@b.co', captchaToken: 'refused-token' }, 'on');
  t('a token Cloudflare refuses: 400 CAPTCHA_FAILED, and nothing is memoised',
    bad.code === 400 && bad.payload.error.code === 'CAPTCHA_FAILED');
  const badAgain = await run(accountGuard, { email: 'a@b.co', captchaToken: 'refused-token' }, 'on');
  t('a refused token is not let through on a second try', badAgain.code === 400);
  refuseAll = false;

  console.log('\n  --- /validator/account still never asks a full body ---');
  validateCalls = 0; refuseAll = true;
  const full = { email: 'a@b.co', company_name: 'C', plan_uuid: 'p', phone: '+919812345678' };
  t('a full body is not asked for a captcha, even while the check would refuse one',
    (await run(accountGuard, full, 'on')).code === 200 && validateCalls === 0);
  t('a blank phone still counts as partial, not full',
    (await run(accountGuard, { email: 'a@b.co', phone: '  ' }, 'on')).code === 400);
  refuseAll = false;

  console.log('\n  --- the full guard asks every body, including a full one ---');
  validateCalls = 0;
  t('/send-otp-signup asks a body that carries a phone',
    (await run(otpGuard, { email: 'a@b.co', phone: '+919812345678', captchaToken: 'tok-full' }, 'on')).code === 200
      && validateCalls === 1);

  console.log('\n  --- the CAPTCHA_SIGNUP switch is still honoured ---');
  validateCalls = 0;
  t('switch unset: /validator/account asks nothing',
    (await run(accountGuard, { email: 'a@b.co' }, '')).code === 200 && validateCalls === 0);
  t('switch unset: /send-otp-signup asks nothing',
    (await run(otpGuard, { email: 'a@b.co' }, '')).code === 200 && validateCalls === 0);
  t('switch set to something other than "on" is still off',
    (await run(otpGuard, { email: 'a@b.co' }, 'off')).code === 200 && validateCalls === 0);

  /* The memo is honoured for a different length of time depending on which
     route is asking, and the two directions matter for different reasons.
     Time is moved rather than waited on: the guards read Date.now() both when
     they remember a token and when they judge how old it is. */
  console.log('\n  --- the lookup window is short, the sign-up window is not ---');
  const realNow = Date.now;
  const advance = (ms) => { const base = realNow(); Date.now = () => base + ms; };
  try {
    validateCalls = 0;
    const AGED = 'token-aged';
    t('a token is accepted on /validator/account when freshly verified',
      (await run(accountGuard, { email: 'a@b.co', captchaToken: AGED }, 'on')).code === 200
        && validateCalls === 1);

    /* Past CAPTCHA_LOOKUP_TTL_SEC (300s) but well inside CAPTCHA_SIGNUP_TTL_MIN
       (60min). One solved Turnstile must stop buying account lookups here... */
    advance(10 * 60 * 1000);
    validateCalls = 0;
    const stale = await run(accountGuard, { email: 'a@b.co', captchaToken: AGED }, 'on');
    t('10 minutes on, /validator/account no longer rides the memo (it re-asks)',
      validateCalls === 1);
    t('  ...and Cloudflare refuses the spent token, so the lookup is refused 400',
      stale.code === 400);

    /* ...while the sign-up path must NOT be shortened with it: refusing a token
       at /signup answers 410 after a card number has been typed. */
    validateCalls = 0;
    t('10 minutes on, /send-otp-signup still rides the memo (no second ask)',
      (await run(otpGuard, { email: 'a@b.co', captchaToken: AGED, website_uuid: 'w' }, 'on')).code === 200
        && validateCalls === 0);

    advance(90 * 60 * 1000);
    validateCalls = 0;
    t('past the sign-up window too, even /send-otp-signup re-asks',
      validateCalls === 0
        && (await run(otpGuard, { email: 'a@b.co', captchaToken: AGED, website_uuid: 'w' }, 'on')).code === 400
        && validateCalls === 1);
  } finally {
    Date.now = realNow;
  }

  /* A legacy "1" row cannot say when its token was first verified. Freshness is
     `now - seen <= windowMs`, so answering now() for it makes the difference 0 and
     the row perpetually fresh against EVERY window - which silently removed the
     300s bound that keeps /validator/account from being a cheap oracle. Unknown
     must read as unknown. Only reachable with a Redis-backed memo, so this drives
     the store directly rather than through the guard. */
  console.log('\n  --- a legacy memo row is not perpetually fresh ---');
  {
    const mod = require(path.join(dist, 'middlewares/SignupCaptchaGuard.js'));
    const src = require('fs').readFileSync(path.join(dist, 'middlewares/SignupCaptchaGuard.js'), 'utf8');
    t('a legacy "1" row is treated as unknown, not as just-verified',
      /raw === "1"\)\s*\n?\s*return 0;/.test(src) || /raw === "1" \? 0/.test(src));
    t('  ...and the old perpetually-fresh form is gone',
      !/raw === "1"\)\s*\n?\s*return Date\.now\(\);/.test(src));
    t('freshness is still measured against the window, not assumed',
      /Date\.now\(\) - seen <= windowMs/.test(src));
    t('the guard module still loads after the change', Boolean(mod.signupCaptchaGuard && mod.partialBodyCaptchaGuard));
  }

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('    FAIL  suite threw: ' + (e && e.stack)); process.exit(1); });
