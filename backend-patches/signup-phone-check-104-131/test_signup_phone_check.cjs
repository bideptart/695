/* Runs against the real google-libphonenumber (NODE_PATH=<default-api>/node_modules) with the
   service stubbed, so no database, no network. node test_signup_phone_check.cjs <guard.js> */
const path = require('path'); const Module = require('module');
const guardPath = path.resolve(process.argv[2]);
let owned = new Set(), lookupCalls = 0, lookupMode = 'ok';
const service = {
  isOwnedDidNumber: async (e164) => owned.has(e164),
  validateOtpDestination: async () => { lookupCalls++; if (lookupMode === 'down') throw new Error('Request failed with status code 503'); return { allowed: lookupMode !== 'landline' }; },
};
const orig = Module._load;
Module._load = function (req, parent, ...rest) { if (req === '../services/SignupIdentityValidationService') return { SignupIdentityValidationService: service }; return orig.call(this, req, parent, ...rest); };
const g = require(guardPath);
let pass = 0, fail = 0; const t = (n, c) => { c ? pass++ : fail++; console.log((c ? '  PASS ' : '  FAIL ') + n); };
const env0 = {}; const on = { SIGNUP_PHONE_LOOKUP: 'on' };
(async () => {
  const c = (p, env = env0) => g.checkSignupPhone(p, { service, env });
  console.log('--- 1. well formed');
  t('empty -> 422 INVALID_PHONE_NUMBER', (await c('')).code === 'INVALID_PHONE_NUMBER');
  t('too short -> 422', (await c('+1 123')).status === 422);
  t('letters -> 422', (await c('call me')).status === 422);
  console.log('--- 2. type');
  const us = await c('+1 650 253 0000'); t(`US number accepted (type ${us.type})`, us.ok && us.e164 === '+16502530000');
  const us2 = await c('16502530000'); t('same number without "+" accepted, same E.164', us2.ok && us2.e164 === '+16502530000');
  const uk = await c('+44 7400 123456'); t(`UK mobile accepted (type ${uk.type})`, uk.ok);
  const inm = await c('+91 98765 43210'); t(`India mobile accepted (type ${inm.type})`, inm.ok);
  const ukl = await c('+44 20 7946 0958'); t(`UK landline refused (type ${ukl.type})`, !ukl.ok && ukl.code === 'INVALID_PHONE_TYPE');
  const tf = await c('+1 800 225 5288'); t(`US toll-free refused (type ${tf.type})`, !tf.ok && tf.code === 'INVALID_PHONE_TYPE');
  console.log('--- 3. our own number');
  owned = new Set(['+16502530000']); const own = await c('+1 650 253 0000'); t('platform DID refused', !own.ok && own.code === 'PHONE_IS_OUR_NUMBER'); owned = new Set();
  console.log('--- 4. optional lookup');
  lookupCalls = 0; await c('+44 7400 123456'); t('lookup OFF by default: provider not called', lookupCalls === 0);
  lookupMode = 'down'; const dn = await c('+44 7400 123456', on); t('lookup ON, provider down: sign-up continues', dn.ok && lookupCalls === 1);
  lookupMode = 'landline'; const ll = await c('+44 7400 123456', on); t('lookup ON, provider says not mobile: refused', !ll.ok && ll.code === 'INVALID_PHONE_TYPE');
  lookupMode = 'ok'; const okk = await c('+44 7400 123456', on); t('lookup ON, provider says mobile: accepted', okk.ok);
  console.log('--- the middleware');
  const run = (mw, body) => new Promise((resolve) => { const res = { code: 200, status(s) { this.code = s; return this; }, send(b) { resolve({ code: this.code, body: b }); return this; } }; mw({ body }, res, () => resolve({ next: true })); });
  t('strict: valid mobile -> next()', (await run(g.signupIdentityValidationGuard, { phone: '+44 7400 123456' })).next === true);
  const r1 = await run(g.signupIdentityValidationGuard, {}); t('strict: no phone -> 422 with a mobile-number message', r1.code === 422 && /valid mobile phone/.test(r1.body.message));
  t('optional: no phone -> next()', (await run(g.signupIdentityValidationGuardOptional, { email: 'a@b.co' })).next === true);
  const r2 = await run(g.signupIdentityValidationGuardOptional, { phone: '+44 20 7946 0958' }); t('optional: landline sent -> 403', r2.code === 403);
  const broken = { isOwnedDidNumber: async () => { throw new Error('db down'); }, validateOtpDestination: async () => ({ allowed: true }) };
  let threw = false; try { await g.checkSignupPhone('+44 7400 123456', { service: broken, env: env0 }); } catch (e) { threw = true; }
  t('owned-DID read failing surfaces as an error (strict guard then answers 503, not a pass)', threw);
  console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
