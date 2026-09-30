/* PWG-3. Two things, both of which have bitten this programme before.
 *
 * 1. The tenant-api guard and the default-api guard must answer IDENTICALLY.
 *    They are separate files because the two services deploy separately and
 *    neither can require from the other's dist - which is exactly how two
 *    copies of a security decision drift apart. Every case below is run
 *    through BOTH and the answers compared.
 * 2. The patcher's placement, driven against a local copy of the real live
 *    bytes of tenant-api's routers/api.js.
 */
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, readFileSync, cpSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const repo = path.resolve(__dirname, '../../../..');
const tenant = require(path.join(repo, 'install/tenant-api/publicWriteGuard.js'));
const base = require(path.join(repo, 'install/default-api/publicWriteGuard.js'));

const SECRET = 'a-long-internal-shared-secret-value-259-chars-in-production';
let checks = 0;
let failed = 0;
const ok = (name, fn) => {
  checks += 1;
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log('1. PARITY - the two guards must not drift');
const cases = [
  ['anonymous, enforce', { mode: 'enforce', authorization: null, sourceIp: '198.51.100.7' }],
  ['anonymous, report', { mode: 'report', authorization: null, sourceIp: '198.51.100.7' }],
  ['legitimate, enforce', { mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '127.0.0.1' }],
  ['legitimate, report', { mode: 'report', authorization: `Bearer ${SECRET}`, sourceIp: '::ffff:127.0.0.1' }],
  ['wrong secret', { mode: 'enforce', authorization: 'Bearer nope', sourceIp: '127.0.0.1' }],
  ['right secret, public source', { mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '203.0.113.9' }],
  ['docker bridge', { mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '172.18.0.4' }],
  ['secret unconfigured', { mode: 'enforce', expectedSecret: '', authorization: `Bearer ${SECRET}`, sourceIp: '127.0.0.1' }],
  ['mode typo is report', { mode: 'enforcing', authorization: null, sourceIp: '8.8.8.8' }],
];
for (const [name, over] of cases) {
  ok(`1.x  ${name}: both guards answer the same`, () => {
    const input = Object.assign({ route: '/r', expectedSecret: SECRET, ownAddresses: '104.194.8.181' }, over);
    assert.deepEqual(tenant.decide(input), base.decide(input));
  });
}
ok('1.y  and the log line is word-for-word the same', () => {
  const input = { route: '/r', expectedSecret: SECRET, mode: 'report', authorization: null, sourceIp: '8.8.8.8' };
  assert.equal(tenant.formatLog(tenant.decide(input)), base.formatLog(base.decide(input)));
});
ok('1.z  MUTANT: a drifted tenant guard IS caught by this comparison', () => {
  const drifted = Object.assign({}, tenant.decide({ route: '/r', expectedSecret: SECRET, mode: 'enforce', authorization: null, sourceIp: '8.8.8.8' }), { allow: true });
  const truth = base.decide({ route: '/r', expectedSecret: SECRET, mode: 'enforce', authorization: null, sourceIp: '8.8.8.8' });
  assert.throws(() => assert.deepEqual(drifted, truth));
});

console.log('2. THE PAIR, on the tenant guard itself');
const d = (over) => tenant.decide(Object.assign({ route: '/api/v1/tenant/company-list', expectedSecret: SECRET, ownAddresses: '104.194.8.181' }, over));
ok('2.1  ATTACK enforce: the cross-tenant disclosure route is refused', () => {
  const v = d({ mode: 'enforce', authorization: null, sourceIp: '198.51.100.7' });
  assert.equal(v.allow, false);
  assert.equal(v.statusCode, 403);
});
ok('2.2  CONTROL enforce: default-api calling it from loopback still works', () => {
  assert.equal(d({ mode: 'enforce', authorization: `Bearer ${SECRET}`, sourceIp: '127.0.0.1' }).allow, true);
});
ok('2.3  ATTACK report: allowed, but recorded', () => {
  const v = d({ mode: 'report', authorization: null, sourceIp: '198.51.100.7' });
  assert.equal(v.allow, true);
  assert.equal(v.refuse, true);
});

console.log('3. the patcher against a local copy of the real live api.js');
const scratch = mkdtempSync(path.join(tmpdir(), 'tenant-pwg-'));
try {
  const tarball = path.join(repo, 'backend-patches/live-bytes-181/20260921T1830Z/default-api-and-tenant-api-dist.tgz');
  execFileSync('tar', ['xzf', tarball, '-C', scratch, 'tenant-api/dist'], { stdio: 'pipe' });
  const dist = path.join(scratch, 'tenant-api/dist');
  const patcher = path.join(repo, 'backend-patches/tenant-api/public-write-guard/patch_tenant_public_write_guard.py');
  const before = readFileSync(path.join(dist, 'routers/api.js'), 'utf8');

  ok('3.1  the replica starts on the live md5 this patcher pins', () => {
    const out = execFileSync('python3', [patcher, dist], { encoding: 'utf8' });
    assert.ok(out.includes('aeb73ddae0b79504cbbef0cb0e0af088'), out);
    assert.ok(out.includes('Nothing written'), out);
  });
  ok('3.2  the dry run left api.js untouched', () => {
    assert.equal(readFileSync(path.join(dist, 'routers/api.js'), 'utf8'), before);
  });
  execFileSync('python3', [patcher, '--apply', dist], { encoding: 'utf8' });
  const after = readFileSync(path.join(dist, 'routers/api.js'), 'utf8');
  for (const r of ['/api/v1/ai/agent-data', '/api/v1/webhook/send-voicemail',
    '/api/v1/webhook/voicemail/send-email', '/api/v1/tenant/company-list']) {
    ok(`3.3  ${r} is guarded before its handler`, () => {
      assert.ok(after.includes(`(0, PublicWriteGuard_1.PublicWriteGuard)("${r}"), this.`), r);
    });
  }
  ok('3.4  CONTROL: a route that already had TenantAuthMiddleware is untouched', () => {
    const m = after.match(/TenantAuthMiddleware/g) || [];
    const n = before.match(/TenantAuthMiddleware/g) || [];
    assert.equal(m.length, n.length);
  });
  ok('3.5  the installed module is byte-identical to the one in install/', () => {
    assert.equal(readFileSync(path.join(dist, 'middlewares/PublicWriteGuard.js'), 'utf8'),
      readFileSync(path.join(repo, 'install/tenant-api/publicWriteGuard.js'), 'utf8'));
  });
  ok('3.6  rollback restores the exact pre-patch bytes', () => {
    execFileSync('python3', [patcher, '--rollback', dist], { encoding: 'utf8' });
    assert.equal(readFileSync(path.join(dist, 'routers/api.js'), 'utf8'), before);
  });
  ok('3.7  a foreign api.js is refused with exit 3', () => {
    const foreign = path.join(scratch, 'foreign');
    cpSync(dist, foreign, { recursive: true });
    const p = path.join(foreign, 'routers/api.js');
    require('node:fs').writeFileSync(p, readFileSync(p, 'utf8').replace('this.path', 'this.path /* edited */'), 'utf8');
    let code = 0;
    try { execFileSync('python3', [patcher, '--apply', foreign], { stdio: 'pipe' }); }
    catch (err) { code = err.status; }
    assert.equal(code, 3);
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (failed === 0) { console.log(`TENANT GUARD PARITY OK. ${checks} checks, 0 failed.`); process.exit(0); }
console.log(`TENANT GUARD PARITY FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
