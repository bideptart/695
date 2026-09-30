/* Standalone behavioural check for the legacy-row hotfix. The legacy "1" value
 * only ever arrives via Redis (written by the OLD memo patch under the old
 * semantics), so this stubs ioredis with a fake client whose get() answers "1"
 * for one specific key - simulating exactly that row - and drives the module's
 * real exported guards against it.
 *
 *   node verify-hotfix.cjs <path to SignupCaptchaGuard.js>
 */
const path = require('path');
const Module = require('module');
const file = process.argv[2];
if (!file) { console.error('usage: <path to SignupCaptchaGuard.js>'); process.exit(2); }

let validateCalls = 0;
const spent = new Set();
const CaptchaServiceStub = { CaptchaService: { validateRequest: async (body) => {
  validateCalls++;
  const token = String((body && body.captchaToken) || '').trim();
  if (!token) throw new Error('Captcha token is required');
  if (spent.has(token)) throw new Error('timeout-or-duplicate');
  spent.add(token);
} } };

// A minimal fake ioredis: one legacy key pre-seeded to "1", everything else a
// real in-memory store so captchaMemoSet/Get behave normally for fresh tokens.
const fakeStore = new Map();
const LEGACY_KEY_TOKEN = 'legacy-row-token';
class FakeRedis {
  constructor() {}
  on() {}
  connect() { return Promise.resolve(); }
  async get(key) {
    if (fakeStore.has(key)) return fakeStore.get(key);
    if (key.includes(require('crypto').createHash('sha256').update(LEGACY_KEY_TOKEN).digest('hex'))) return '1';
    return null;
  }
  async set(key, val) { fakeStore.set(key, val); return 'OK'; }
}

const real = Module._load;
Module._load = function (req) {
  if (req.endsWith('/services/CaptchaService')) return CaptchaServiceStub;
  if (req === 'ioredis') return FakeRedis;
  return real.apply(this, arguments);
};

delete require.cache[require.resolve(path.resolve(file))];
const guard = require(path.resolve(file));

let pass = 0, fail = 0;
const t = (name, ok, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const call = (fn, body) => new Promise((resolve) => {
  const res = { status: (code) => ({ send: () => resolve(code) }) };
  Promise.resolve(fn({ body, headers: {} }, res, () => resolve(200)));
});

(async () => {
  process.env.CAPTCHA_SIGNUP = 'on';
  await new Promise((r) => setTimeout(r, 50)); // let the redis client "connect"

  console.log('  --- the legacy "1" row, on the OTP-window-protecting route ---');
  validateCalls = 0;
  const first = await call(guard.signupCaptchaGuard, { email: 'x@y.co', captchaToken: LEGACY_KEY_TOKEN, website_uuid: 'w' });
  t('a legacy row is NOT treated as pre-verified: Cloudflare is still asked',
    validateCalls === 1, `code=${first}`);
  t('a fresh, unspent token is accepted', first === 200);

  console.log('\n  --- the same call again: now genuinely fresh, memo should hold ---');
  validateCalls = 0;
  const second = await call(guard.signupCaptchaGuard, { email: 'x@y.co', captchaToken: LEGACY_KEY_TOKEN, website_uuid: 'w' });
  t('the SAME token, now freshly memoised, rides the memo (no second Cloudflare ask)',
    validateCalls === 0 && second === 200);

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  FAIL  threw: ' + (e && e.stack)); process.exit(1); });
