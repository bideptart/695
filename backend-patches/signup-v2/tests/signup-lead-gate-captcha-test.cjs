/* The human check on /validator/account (edit 4 of patch_default_api_signup_lead_gate.py).
 * It must bite on exactly one thing - a PARTIAL body, which is the enumeration
 * shape - and stay out of the way of the full bodies the current /sign-up flow
 * sends, which carry no captchaToken and must keep working.
 *   node backend-patches/signup-v2/tests/signup-lead-gate-captcha-test.cjs <dist dir> */
const path = require('path');
const Module = require('module');
const dist = process.argv[2];
if (!dist) { console.error('usage: <dist dir>'); process.exit(2); }

let validateCalls = 0;
let captchaVerdict = 'pass';
/* Named so the chain can be identified by WHAT each guard is rather than by
   where it sits - the live chain gained a rate limiter since this was written,
   and position-based assertions broke on it. */
const IDENTITY_GUARD = function identityGuard() {};
const RATE_LIMIT = function rateLimit(req, res, next) { return next(); };
const real = Module._load;
Module._load = function (req) {
  if (req.endsWith('/services/CaptchaService')) return { CaptchaService: { validateRequest: async () => {
    validateCalls++;
    if (captchaVerdict !== 'pass') throw new Error('Captcha token is required');
  } } };
  if (req.endsWith('express')) {
    const routes = {};
    const router = { post: (p, ...rest) => { routes[p] = rest.slice(0, -1); }, __routes: routes };
    return { __esModule: true, default: { Router: () => router } };
  }
  if (req.endsWith('/helpers/responseHelper')) return { catchErrors: (f) => f };
  if (req.endsWith('/controllers/ValidatorController')) return { __esModule: true, default: class { account() {} did() {} } };
  if (req.endsWith('/middlewares/SignupIdentityValidationGuard')) return {
    signupIdentityValidationGuard: IDENTITY_GUARD, signupIdentityValidationGuardOptional: IDENTITY_GUARD };
  /* The live route puts the per-IP limiter first; the snapshot had no such import. */
  if (req.endsWith('/middlewares/RateLimit')) return { RateLimit: RATE_LIMIT };
  return real.apply(this, arguments);
};

const mod = require(path.join(dist, 'routers/validatorRoute.js'));
const chain = (mod.default && mod.default.__routes ? mod.default.__routes : {})['/account'] || [];
const iRate = chain.indexOf(RATE_LIMIT);
const iIdentity = chain.indexOf(IDENTITY_GUARD);
/* Whatever is neither the limiter nor the identity guard is the captcha guard. */
const iCaptcha = chain.findIndex((g) => g !== RATE_LIMIT && g !== IDENTITY_GUARD);
let pass = 0, fail = 0;
const t = (n, ok) => { ok ? pass++ : fail++; console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${n}`); };

const run = (body, env) => new Promise((resolve) => {
  const prev = process.env.CAPTCHA_SIGNUP;
  process.env.CAPTCHA_SIGNUP = env;
  const guard = chain[iCaptcha];
  const res = { status: (code) => ({ send: (payload) => { process.env.CAPTCHA_SIGNUP = prev || ''; resolve({ code, payload }); } }) };
  Promise.resolve(guard({ body }, res, () => { process.env.CAPTCHA_SIGNUP = prev || ''; resolve({ code: 200 }); }));
});

/* Bail before the assertions rather than throwing inside a promise: this suite's
   exit code is what apply-lead-gate.sh uses to decide whether to roll back, so it
   must never exit 0 on a dist that is not patched. */
if (iCaptcha < 0 || iIdentity < 0 || typeof chain[iCaptcha] !== 'function') {
  console.log(`    FAIL  /account chain has ${chain.length} guard(s) and no captcha guard - this dist is NOT patched`);
  process.exit(1);
}

(async () => {
  t('the captcha guard runs before the identity guard', iCaptcha < iIdentity);
  t('the per-IP limiter still runs first, so the cheapest brake is the outermost',
    iRate < 0 || iRate < iCaptcha);

  console.log('  --- the enumeration shape is braked ---');
  validateCalls = 0; captchaVerdict = 'pass';
  t('an email-only body IS put through the human check', (await run({ email: 'a@b.co' }, 'on')).code === 200 && validateCalls === 1);
  captchaVerdict = 'fail';
  const refused = await run({ email: 'a@b.co' }, 'on');
  t('an email-only body with no usable token is refused 400 CAPTCHA_FAILED',
    refused.code === 400 && refused.payload.error.code === 'CAPTCHA_FAILED');

  console.log('  --- the sign-up flow that exists today is untouched ---');
  validateCalls = 0; captchaVerdict = 'fail';
  const full = { email: 'a@b.co', company_name: 'C', plan_uuid: 'p', phone: '+919812345678' };
  t('a full body is never asked for a captcha, even while the check would refuse one',
    (await run(full, 'on')).code === 200 && validateCalls === 0);
  t('a blank phone counts as partial, not full', (await run({ email: 'a@b.co', phone: '  ' }, 'on')).code === 400);

  console.log('  --- the switch is still honoured ---');
  validateCalls = 0; captchaVerdict = 'fail';
  t('CAPTCHA_SIGNUP unset: nothing is checked (a box without the switch keeps working)',
    (await run({ email: 'a@b.co' }, '')).code === 200 && validateCalls === 0);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('    FAIL  suite threw: ' + (e && e.message)); process.exit(1); });
