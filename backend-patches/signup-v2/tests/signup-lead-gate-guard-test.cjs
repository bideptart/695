/* The optional guard the sign-up pop-up needs (patch_default_api_signup_lead_gate.py).
 * Run against a dist tree the patch has been applied to:
 *   node backend-patches/signup-v2/tests/signup-lead-gate-guard-test.cjs <dist dir> */
const path = require('path');
const Module = require('module');
const dist = process.argv[2];
const real = Module._load;
Module._load = function (req, parent, isMain) {
  if (req.includes('SignupIdentityValidationService')) {
    return { SignupIdentityValidationService: { isMobilePhone: async (p) => String(p || '').endsWith('7') } };
  }
  return real.apply(this, arguments);
};
const g = require(path.join(dist, 'middlewares/SignupIdentityValidationGuard.js'));
if (typeof g.signupIdentityValidationGuardOptional !== 'function') {
  console.log('    FAIL  signupIdentityValidationGuardOptional is missing - this dist is NOT patched');
  process.exit(1);
}
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const run = (guard, body) => new Promise((resolve) => {
  const res = { status: (code) => ({ send: (payload) => resolve({ code, payload }) }) };
  guard(body, res, () => resolve({ code: 200, payload: null }));
});
(async () => {
  t('optional: no phone at all is let through', (await run(g.signupIdentityValidationGuardOptional, { body: { email: 'a@b.co' } })).code === 200);
  t('optional: an empty or blank phone is let through', (await run(g.signupIdentityValidationGuardOptional, { body: { phone: '' } })).code === 200 && (await run(g.signupIdentityValidationGuardOptional, { body: { phone: '   ' } })).code === 200);
  t('optional: a landline that IS sent is still refused', (await run(g.signupIdentityValidationGuardOptional, { body: { phone: '+15550100' } })).code === 403);
  t('optional: a mobile that IS sent passes', (await run(g.signupIdentityValidationGuardOptional, { body: { phone: '+15550107' } })).code === 200);
  t('strict: unchanged - a missing phone is still refused on /signup', (await run(g.signupIdentityValidationGuard, { body: {} })).code === 403);
  t('strict: a mobile still passes', (await run(g.signupIdentityValidationGuard, { body: { phone: '+15550107' } })).code === 200);
  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
