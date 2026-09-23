/* The call-report routes had no permission key; the management routes beside
 * them did.
 *
 * THE DEFECT, measured read-only on 104.194.8.181, 21 Sep 2026,
 * routers/tenantRoute.js md5 37524bfa48a28e9d5a3dd9634c81bb16, 88 lines:
 * sixteen routes that RETURN call-report data carry `AuthMiddleware` and
 * nothing else. POSITIVE CONTROL: `RequirePermission` appears 7 times in the
 * SAME file - every greeting and IVR MANAGEMENT route has a key. So the writes
 * are guarded and the reads are not, and that asymmetry is the finding.
 *
 * WHAT THIS TEST IS. It applies the real apply-*.sh to a byte-identical copy of
 * the real live bytes, then drives the REAL `RequirePermission` from the live
 * `middlewares/PermissionGuard.js` with only the tree lookup injected, in both
 * modes, with an attack and a control for each.
 *
 * WHY REPORT MODE IS THE POINT. PERMISSION_ENFORCE is `enforce` on 181 and the
 * live guard treats unset/typo as enforce, so a guard added with the default
 * mode would start refusing customers on the next restart. Sections 3 and 4
 * prove the explicit per-route mode wins over the environment.
 *
 * IT MUST BE ABLE TO FAIL.
 *   MCM_RPT_MUTANT=1 node tests/report-permission-test.cjs
 * leaves the edit off and the attack rows must fail.
 *
 * Run: node tests/report-permission-test.cjs   (0 = pass, 1 = fail, 2 = cannot run)
 */

const assert = require('node:assert');
const { existsSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const MUTANT = process.env.MCM_RPT_MUTANT === '1';

const ROOT = [resolve(process.cwd()), resolve(__dirname, '..')]
  .find((d) => existsSync(join(d, 'backend-patches/c1-guard-dist/edits/e13_tenant_report_permission.py')));
if (!ROOT) {
  console.error('CANNOT RUN: backend-patches/c1-guard-dist/edits/e13_tenant_report_permission.py not found.');
  process.exit(2);
}
const PKG = join(ROOT, 'backend-patches/c1-guard-dist');
const LIVE = join(PKG, 'live-bytes/default-api/dist');

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};
const isTrue = (label, v) => ok(label, v === true, true);

const scratch = mkdtempSync(join(tmpdir(), 'mcm-rpt-'));
const rig = join(scratch, 'dist');
mkdirSync(rig, { recursive: true });
cpSync(LIVE, rig, { recursive: true });
writeFileSync(join(rig, 'package.json'), '{ "type": "commonjs" }\n');

const pristine = readFileSync(join(LIVE, 'routers/tenantRoute.js'), 'utf8');
if (!MUTANT) {
  const r = spawnSync('bash', [join(PKG, 'apply-tenant-report-permission.sh'), '--apply', '--root', rig], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.error('CANNOT RUN: the patcher would not apply to the live bytes.');
    console.error(r.stdout || r.stderr);
    process.exit(2);
  }
}
const routeText = readFileSync(join(rig, 'routers/tenantRoute.js'), 'utf8');

/* The tree lookup and the scope lookup are the two things that need a
   database. Everything else - the guard, the mode, the message - is live. */
const TREE = { allow: true, throws: false };
writeFileSync(join(rig, 'services/PermissionTreeService.js'), `
const TREE = require('./__tree');
/* __esModule matters: the guard uses __importDefault, which wraps a module
   that does not declare it, and .default.decide would then be undefined - a
   thrown error that report mode lets through, which would look like a pass. */
exports.__esModule = true;
module.exports.__esModule = true;
module.exports.default = { decide: async (auth, key) => {
  const t = TREE.get();
  if (t.throws) throw new Error('roles table unreadable');
  return { decision: t.allow ? { ok: true } : { ok: false, reason: 'not_in_tree', key },
           context: { systemRole: auth.roles, roleUuid: null, customRoleUuid: null, chosen: { source: 'role' } } };
} };
`);
writeFileSync(join(rig, 'services/__tree.js'), `
let s = { allow: true, throws: false };
module.exports = { get: () => s, set: (n) => { s = n; } };
`);
/* AdminScopeService is required at the guard's module load and reaches for
   sequelize. It is only CALLED for routes that name a target person, and none
   of these do (no `options.target` is ever passed below), so it is stubbed to
   keep the rig off a database. If the guard ever started calling it for these
   routes this stub would return ok and the section-4 attack rows would go
   green with no refusal - which the mutant run would catch. */
writeFileSync(join(rig, 'services/AdminScopeService.js'), `
exports.__esModule = true;
module.exports.__esModule = true;
module.exports.default = { decide: async () => { throw new Error('AdminScopeService must not be reached for a route with no target'); } };
`);
const treeState = require(join(rig, 'services/__tree.js'));
const guard = require(join(rig, 'middlewares/PermissionGuard.js'));

const READ_ROUTES = [
  '/call-history', '/local-call-list', '/report/call-list', '/report/phone-call-list',
  '/report/call-analytics', '/report/inbound-calls', '/report/call-volume',
  '/report/agents', '/report/agent/analytics', '/report/call-queue',
  '/report/call-queue/list', '/report/call-queue/series', '/calls/graph',
  '/report/call-list/delete/:uuid', '/report/history/:uuid', '/report/sms-list',
];

const res = () => {
  const r = { code: 200, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};

/** One request through the REAL RequirePermission. */
async function request(auth, opts = {}) {
  treeState.set({ allow: opts.allow !== false, throws: opts.throws === true });
  const had = process.env.PERMISSION_ENFORCE;
  if (opts.env === undefined) delete process.env.PERMISSION_ENFORCE; else process.env.PERMISSION_ENFORCE = opts.env;
  try {
    const mw = guard.RequirePermission('reports.action.call', opts.options || { mode: 'report' });
    const response = res();
    let passed = false;
    await new Promise((done) => {
      Promise.resolve(mw({ auth, body: {}, params: {}, route: { path: '/report/call-list' }, originalUrl: '/api/tenant/report/call-list' },
        response, () => { passed = true; done(); })).then(done, done);
      setTimeout(done, 40);
    });
    return { passed, code: response.code, body: response.body };
  } finally {
    if (had === undefined) delete process.env.PERMISSION_ENFORCE; else process.env.PERMISSION_ENFORCE = had;
  }
}

const agent = { uuid: 'agent-1', company_uuid: 'company-1', roles: 'AGENT' };

(async () => {
/* ================================================================== */
console.log('\n§1  the defect, and the edit, on the real live bytes');
/* ================================================================== */
ok('1.1  CONTROL: the pristine live file DOES guard its management routes',
  (pristine.match(/RequirePermission/g) || []).length, 7);
for (const path of READ_ROUTES) {
  const line = pristine.split('\n').find((l) => l.includes(`"${path}"`));
  isTrue(`1.x  the pristine live ${path} carried NO permission key`, !!line && !line.includes('RequirePermission'));
}
isTrue('1.2  NEGATIVE CONTROL: an invented route name is not in the file', !pristine.includes('/report/zzqqnothing'));

console.log('');
for (const path of READ_ROUTES) {
  const line = routeText.split('\n').find((l) => l.includes(`"${path}"`));
  ok(`2.x  ${path} now carries the reports key`,
    !!line && line.includes('RequirePermission)("reports.action.call", mcmShadow)'), true);
}
/* The key catalogue control: mediaRoute.js is live-byte-copied by
   c2-recordings-scope, and its recording route uses a reports.action.* key. */
ok('2.1  the key namespace is one the live dist already uses elsewhere',
  readFileSync(join(ROOT, 'backend-patches/c2-recordings-scope/live-bytes/default-api/routers/mediaRoute.js'), 'utf8')
    .includes('reports.action.'), true);
{
  const line = routeText.split('\n').find((l) => l.includes('"/report/call-list"')) || '';
  ok('2.2  the guard runs AFTER auth and BEFORE the handler',
    line.includes('RequirePermission') && line.indexOf('AuthMiddleware') < line.indexOf('RequirePermission'), true);
}
ok('2.3  CONTROL: the MANAGEMENT routes in the same file were neither touched nor duplicated',
  (routeText.match(/settings\.action\.greeting\.add/g) || []).length,
  (pristine.match(/settings\.action\.greeting\.add/g) || []).length);
ok('2.4  and the file still parses', spawnSync('node', ['--check', join(rig, 'routers/tenantRoute.js')]).status, 0);

/* ================================================================== */
console.log('\n§3  REPORT mode: it measures, it does not refuse');
/* ================================================================== */
{
  const refusedByTree = await request(agent, { allow: false, options: { mode: 'report' } });
  ok('3.1  a role without the key is LET THROUGH in report mode', refusedByTree.passed, true);
  const allowed = await request(agent, { allow: true, options: { mode: 'report' } });
  ok('3.2  CONTROL: a role with the key is let through too', allowed.passed, true);
  ok('3.3  the explicit per-route mode BEATS PERMISSION_ENFORCE=enforce',
    (await request(agent, { allow: false, env: 'enforce', options: { mode: 'report' } })).passed, true);
  ok('3.4  and it beats an unset variable, which this guard reads as enforce',
    (await request(agent, { allow: false, env: undefined, options: { mode: 'report' } })).passed, true);
}

/* ================================================================== */
console.log('\n§4  ENFORCE, when the owner\'s developer flips it: attack and control');
/* ================================================================== */
{
  const attack = await request(agent, { allow: false, options: { mode: 'enforce' } });
  ok('4.1  ATTACK: a role without the reports key is refused', attack.code, 403);
  ok('4.2  and the handler was never reached', attack.passed, false);
  const control = await request(agent, { allow: true, options: { mode: 'enforce' } });
  ok('4.3  CONTROL: a role that HAS the key reaches the handler', control.passed, true);
  ok('4.4  so 4.1 is a refusal, not a broken guard', [attack.passed, control.passed], [false, true]);
  const noAuth = await request({ uuid: '', company_uuid: '' }, { options: { mode: 'enforce' } });
  ok('4.5  a request with no session is 401, whatever the tree says', noAuth.code, 401);
  const broken = await request(agent, { throws: true, options: { mode: 'enforce' } });
  ok('4.6  a tree lookup that throws REFUSES in enforce mode', broken.passed, false);
  ok('4.7  CONTROL: the same failure is let through in report mode',
    (await request(agent, { throws: true, options: { mode: 'report' } })).passed, true);
}

/* ================================================================== */
console.log('\n§5  what this does NOT do, asserted so nobody reads more into it');
/* ================================================================== */
isTrue('5.1  it adds no row-level narrowing: no queue or extension filter is introduced',
  !/forward_value|accountcode|queue_uuids/.test(routeText));
isTrue('5.2  the two routes that already had ScopeListFilter still have it',
  (routeText.match(/ScopeListFilter/g) || []).length >= 3);
isTrue('5.3  no second mode switch was invented', !/REPORT_PERMISSION_ENFORCE/.test(routeText));

console.log(`\n${checks} checks, ${failed} failed`);
if (MUTANT && failed === 0) {
  console.log('MUTANT RUN PASSED - that is itself the failure: the suite cannot tell the edit is missing.');
  process.exit(1);
}
process.exit(failed ? 1 : 0);
})().catch((error) => { console.error('REFUSED:', error && error.stack); process.exit(2); });
