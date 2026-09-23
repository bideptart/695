/* /validator/account after patch_default_api_signup_lead_gate.py: what it checks
 * now depends on what the body carries, and a partial body must never check LESS
 * than it was given nor MORE than it was given.
 *   node backend-patches/signup-v2/tests/signup-lead-gate-account-test.cjs <dist dir>
 * The models are stubbed, so this runs anywhere - no database, no API box. */
const path = require('path');
const Module = require('module');
const dist = process.argv[2];
if (!dist) { console.error('usage: <dist dir>'); process.exit(2); }

/* The rows the stubbed tables hold. Note the user with NO phone: an email-only
   body must not be matched against it by an empty phone. */
const USERS = [
  { email: 'taken@mcmbpo.com', phone: '+919812345678' },
  { email: 'nophone@mcmbpo.com', phone: '' },
];
const COMPANIES = ['Taken Co'];
const PLANS = ['plan-real'];

let lastUserLookup = null;
const OP_OR = Symbol('Op.or');
const real = Module._load;
Module._load = function (req) {
  if (req === 'sequelize') return { Op: { or: OP_OR }, ValidationError: class {} };
  if (req.endsWith('/models/User')) return { __esModule: true, default: { findOne: async (q) => { lastUserLookup = q; const clauses = q.where[OP_OR];
    return USERS.find((u) => clauses.some((c) => ('email' in c ? c.email === u.email : c.phone === u.phone))) || null; } } };
  if (req.endsWith('/models/Company')) return { __esModule: true, default: { count: async (q) => (COMPANIES.includes(q.where.name) ? 1 : 0) } };
  if (req.endsWith('/models/Plan')) return { __esModule: true, default: { findOne: async (q) => (PLANS.includes(q.where.uuid) ? { uuid: q.where.uuid } : null) } };
  if (req.endsWith('/models/DIDNumber')) return { __esModule: true, default: { count: async () => 0 } };
  if (req.endsWith('/helpers/CommonHelper')) return { __esModule: true, default: { sanitizePhoneNumber: (p) => String(p || '').replace(/[^\d+]/g, '') } };
  if (req.endsWith('/responses/authResponse')) return { __esModule: true, default: { EMAIL_NOT_UNIQUE: 'EMAIL_NOT_UNIQUE', PHONE_NOT_UNIQUE: 'PHONE_NOT_UNIQUE', COMPANY_NOT_UNIQUE: 'COMPANY_NOT_UNIQUE', DID_NOT_UNIQUE: 'DID_NOT_UNIQUE' } };
  if (req.endsWith('/responses/userResponse')) return { __esModule: true, default: { PLAN_UNAVAILABLE: 'PLAN_UNAVAILABLE' } };
  if (req.endsWith('/responses/globalResponse')) return { __esModule: true, default: { SUCCESS: 'SUCCESS' } };
  if (req.endsWith('./BaseController')) return { __esModule: true, default: class { sendError(res, code) { return { ok: false, code }; } sendSuccess(res, code) { return { ok: true, code }; } } };
  return real.apply(this, arguments);
};

const Controller = require(path.join(dist, 'controllers/ValidatorController.js')).default;
const c = new Controller();
const ask = (body, orgId) => c.account({ body, headers: orgId ? { 'x-org-id': orgId } : {} }, {});

let pass = 0, fail = 0;
const t = (n, ok) => { ok ? pass++ : fail++; console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${n}`); };

(async () => {
  console.log('  --- the pop-up: an email on its own ---');
  t('a free email is accepted with no company, phone or plan in the body',
    (await ask({ email: 'fresh@mcmbpo.com' })).code === 'SUCCESS');
  t('an email that already has an account is refused',
    (await ask({ email: 'taken@mcmbpo.com' })).code === 'EMAIL_NOT_UNIQUE');
  t('an email-only body looks up the email ALONE - an empty phone must not match a user who has none',
    (await ask({ email: 'fresh@mcmbpo.com' })).code === 'SUCCESS' && lastUserLookup.where[OP_OR].length === 1);
  t('the same, proven against the row that would have matched',
    (await ask({ email: 'other@mcmbpo.com', phone: '' })).code === 'SUCCESS');
  t('an email-only body does not invent a company or plan complaint',
    (await ask({ email: 'fresh@mcmbpo.com' })).code !== 'COMPANY_NOT_UNIQUE');

  console.log('  --- the details screen: the whole body, every check it always ran ---');
  const full = { email: 'fresh@mcmbpo.com', company_name: 'Fresh Co', plan_uuid: 'plan-real', phone: '+919899999999' };
  t('a clean full body passes', (await ask(full)).code === 'SUCCESS');
  t('a taken mobile is still refused', (await ask({ ...full, phone: '+919812345678' })).code === 'PHONE_NOT_UNIQUE');
  t('a taken email is still refused first', (await ask({ ...full, email: 'taken@mcmbpo.com' })).code === 'EMAIL_NOT_UNIQUE');
  t('a taken company name is still refused', (await ask({ ...full, company_name: 'Taken Co' })).code === 'COMPANY_NOT_UNIQUE');
  t('an unknown plan is still refused', (await ask({ ...full, plan_uuid: 'plan-nope' })).code === 'PLAN_UNAVAILABLE');
  t('a full body looks up email AND phone', lastUserLookup.where[OP_OR].length === 2);

  console.log('  --- the website scope is still applied ---');
  await ask({ email: 'fresh@mcmbpo.com' }, 'org-1');
  t('x-org-id still narrows the user lookup to that website', Boolean(lastUserLookup.include));
  await ask({ email: 'fresh@mcmbpo.com' });
  t('no x-org-id, no narrowing (unchanged)', lastUserLookup.include === undefined);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
