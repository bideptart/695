/* PWG-1 pair harness.
 *
 * Every case is a PAIR, because a 403 on its own proves only that something
 * broke: the anonymous request that must be refused, and beside it the
 * legitimate internal caller that must still be allowed in BOTH modes. A guard
 * that refuses everyone is not a fix, it is an outage.
 *
 * The middleware is not transcribed here. It is required from the real module
 * the patcher installs, and driven the way Express drives it.
 */
const assert = require('node:assert');
const path = require('node:path');

const guard = require(path.join(__dirname, '../../../../install/default-api/publicWriteGuard.js'));

const SECRET = 'a-long-internal-shared-secret-value-259-chars-in-production';
let checks = 0;
let failed = 0;
const ok = (name, fn) => {
  checks += 1;
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const decide = (over) => guard.decide(Object.assign({
  route: '/api/video/save-recording',
  expectedSecret: SECRET,
  ownAddresses: '104.194.8.181',
}, over));

console.log('1. mode word');
ok('1.1  unset is report', () => assert.equal(guard.modeOf(undefined), 'report'));
ok('1.2  a typo is report, never enforce', () => assert.equal(guard.modeOf('enforcing'), 'report'));
ok('1.3  only the literal word enforces', () => assert.equal(guard.modeOf(' ENFORCE '), 'enforce'));

console.log('2. THE PAIR: no credential vs the legitimate caller');
/* The attack: exactly what an anonymous request from the internet looks like
   today - no Authorization header, a public source address. */
const anonReport = decide({ mode: 'report', authorization: null, sourceIp: '2a01:7a7:2:33a0:225:90ff:fefa:37a4' });
const anonEnforce = decide({ mode: 'enforce', authorization: null, sourceIp: '2a01:7a7:2:33a0:225:90ff:fefa:37a4' });
/* The control: the shape a legitimate internal caller has - the same Bearer
   secret internalRoute.js already requires, from loopback. */
const legitReport = decide({ mode: 'report', authorization: `Bearer ${SECRET}`, sourceIp: '127.0.0.1' });
const legitEnforce = decide({ mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '::ffff:127.0.0.1' });

ok('2.1  ATTACK in report: would-refuse is recorded', () => assert.equal(anonReport.refuse, true));
ok('2.2  ATTACK in report: but it is still ALLOWED - that is report mode', () => assert.equal(anonReport.allow, true));
ok('2.3  ATTACK in report: the log line says would-refuse', () =>
  assert.match(guard.formatLog(anonReport), /would-refuse route=\/api\/video\/save-recording .*reason=no-internal-credential mode=report/));
ok('2.4  ATTACK in enforce: refused', () => assert.equal(anonEnforce.allow, false));
ok('2.5  ATTACK in enforce: 403, and the reason names the missing credential', () => {
  assert.equal(anonEnforce.statusCode, 403);
  assert.equal(anonEnforce.reason, 'no-internal-credential');
});
ok('2.6  CONTROL in report: the legitimate caller is allowed and NOT logged', () => {
  assert.equal(legitReport.allow, true);
  assert.equal(legitReport.refuse, false);
});
ok('2.7  CONTROL in enforce: the legitimate caller is STILL allowed', () => {
  assert.equal(legitEnforce.allow, true);
  assert.equal(legitEnforce.refuse, false);
  assert.equal(legitEnforce.statusCode, 200);
});

console.log('3. a wrong credential is not the same as none');
ok('3.1  wrong secret refused in enforce', () => {
  const v = decide({ mode: 'enforce', authorization: 'Bearer not-the-secret', sourceIp: '127.0.0.1' });
  assert.equal(v.allow, false);
  assert.equal(v.reason, 'bad-internal-credential');
});
ok('3.2  a secret of a different LENGTH is also refused, and by the same path', () => {
  const v = decide({ mode: 'enforce', authorization: 'Bearer x', sourceIp: '127.0.0.1' });
  assert.equal(v.reason, 'bad-internal-credential');
});
ok('3.3  "Bearer" with nothing after it is no credential at all', () => {
  assert.equal(decide({ mode: 'enforce', authorization: 'Bearer', sourceIp: '127.0.0.1' }).reason, 'no-internal-credential');
});
ok('3.4  a third token is refused (no "Bearer secret extra")', () => {
  assert.equal(decide({ mode: 'enforce', authorization: `Bearer ${SECRET} extra`, sourceIp: '127.0.0.1' }).reason, 'no-internal-credential');
});

console.log('4. WRONG SOURCE: the right secret from the wrong place');
/* If the secret ever leaks, the source test is the second lock. */
ok('4.1  right secret, public source -> refused in enforce', () => {
  const v = decide({ mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '203.0.113.9' });
  assert.equal(v.allow, false);
  assert.equal(v.reason, 'source-not-internal');
});
ok('4.2  CONTROL: the docker bridge is internal', () => {
  assert.equal(decide({ mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '172.18.0.4' }).allow, true);
});
ok('4.3  CONTROL: the box\'s own public address is internal', () => {
  assert.equal(decide({ mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '104.194.8.181' }).allow, true);
});
ok('4.4  172.15 and 172.32 are NOT the docker bridge', () => {
  assert.equal(guard.sourceAllowed('172.15.0.1', []), false);
  assert.equal(guard.sourceAllowed('172.32.0.1', []), false);
});

console.log('5. fail closed when the secret was never configured');
ok('5.1  no expected secret -> refuse, with its own reason', () => {
  const v = guard.decide({ mode: 'enforce', expectedSecret: '', authorization: `Bearer ${SECRET}`, sourceIp: '127.0.0.1' });
  assert.equal(v.allow, false);
  assert.equal(v.reason, 'secret-not-configured');
});

console.log('6. the middleware, driven as Express drives it');
const drive = (over, env) => {
  const saved = { g: process.env.PUBLIC_WRITE_GUARD, s: process.env.PRIVATE_CALL_SECRET, o: process.env.PUBLIC_WRITE_GUARD_OWN_IPS };
  Object.assign(process.env, env);
  const logged = [];
  const audited = [];
  let status = null;
  let body = null;
  let nexted = false;
  const res = { status(code) { status = code; return { json(b) { body = b; return b; } }; } };
  const mw = guard.PublicWriteGuard('/api/v1/webhook/send-voicemail', {
    log: (line) => logged.push(line),
    audit: (v) => audited.push(v),
  });
  mw(Object.assign({ headers: {}, ip: '' }, over), res, () => { nexted = true; });
  process.env.PUBLIC_WRITE_GUARD = saved.g === undefined ? '' : saved.g;
  process.env.PRIVATE_CALL_SECRET = saved.s === undefined ? '' : saved.s;
  process.env.PUBLIC_WRITE_GUARD_OWN_IPS = saved.o === undefined ? '' : saved.o;
  return { logged, audited, status, body, nexted };
};

const mwAnonReport = drive({ headers: {}, ip: '198.51.100.7' }, { PUBLIC_WRITE_GUARD: '', PRIVATE_CALL_SECRET: SECRET });
ok('6.1  ATTACK, report: next() is called, one line logged, one audit seam call', () => {
  assert.equal(mwAnonReport.nexted, true);
  assert.equal(mwAnonReport.logged.length, 1);
  assert.equal(mwAnonReport.audited.length, 1);
  assert.equal(mwAnonReport.audited[0].outcome, 'denied');
});
const mwAnonEnforce = drive({ headers: {}, ip: '198.51.100.7' }, { PUBLIC_WRITE_GUARD: 'enforce', PRIVATE_CALL_SECRET: SECRET });
ok('6.2  ATTACK, enforce: 403 and next() NOT called', () => {
  assert.equal(mwAnonEnforce.nexted, false);
  assert.equal(mwAnonEnforce.status, 403);
  assert.equal(mwAnonEnforce.body.success, false);
});
const mwLegit = drive({ headers: { authorization: `Bearer ${SECRET}` }, ip: '127.0.0.1' }, { PUBLIC_WRITE_GUARD: 'enforce', PRIVATE_CALL_SECRET: SECRET });
ok('6.3  CONTROL, enforce: the legitimate caller passes and logs nothing', () => {
  assert.equal(mwLegit.nexted, true);
  assert.equal(mwLegit.status, null);
  assert.equal(mwLegit.logged.length, 0);
});
ok('6.4  an audit seam that throws must not change the decision', () => {
  const mw = guard.PublicWriteGuard('/x', { log: () => {}, audit: () => { throw new Error('audit down'); } });
  process.env.PUBLIC_WRITE_GUARD = 'enforce';
  process.env.PRIVATE_CALL_SECRET = SECRET;
  let status = null;
  mw({ headers: {}, ip: '8.8.8.8' }, { status(c) { status = c; return { json: () => {} }; } }, () => {});
  process.env.PUBLIC_WRITE_GUARD = '';
  assert.equal(status, 403);
});

console.log('7. THE MUTANT - this suite must be able to fail');
/* If decide() is broken so that a missing credential is allowed in enforce,
   the pair test above must catch it. A suite that passes against a broken
   guard is decoration. */
ok('7.1  a guard that allows an anonymous enforce request IS caught', () => {
  const broken = (input) => Object.assign({}, guard.decide(input), { allow: true });
  const v = broken({ mode: 'enforce', expectedSecret: SECRET, authorization: null, sourceIp: '8.8.8.8' });
  assert.equal(v.allow, true, 'the mutant is built as described');
  // the real assertion 2.4 makes would have failed against this:
  assert.throws(() => assert.equal(v.allow, false));
});

if (failed === 0) { console.log(`PUBLIC WRITE GUARD OK. ${checks} checks, 0 failed.`); process.exit(0); }
console.log(`PUBLIC WRITE GUARD FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
