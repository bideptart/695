/* contact-center-authz: the two default-api patchers and their shared rollback,
 * driven through the whole lifecycle against a replica of the dated read of 181.
 *
 * -----------------------------------------------------------------------------
 * THE THING THIS TEST WAS WRITTEN TO CATCH
 *
 * Until RC2 phase 4 this package carried NO `EXPECTED_MD5` anywhere. It would
 * have patched whatever bytes it found, in whatever chain position it found
 * them, and said nothing about it. Sections 6 and 7 are the two refusals, and
 * they have to read DIFFERENTLY: a file carrying a later package's marker is an
 * ORDERING mistake that a rollback of that package fixes, and a file that has
 * simply moved is DRIFT that wants the pin re-cut. Section 8 is the control -
 * the same replica untampered must still be accepted, or exit 3 would only mean
 * "it refuses everything".
 *
 * `rollback-queue-scope-guard.sh` also restored file by file, so a missing
 * backup on the SEVENTH target was found after six had been overwritten.
 * Section 10 destroys exactly that backup and requires that NOTHING is restored.
 *
 * Nothing here contacts a host. The replica is the dated read-only copy of 181
 * already in this branch.
 */

const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
        existsSync, unlinkSync, cpSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, dirname, relative, resolve } = require('node:path');

const PACKAGE = join(__dirname, '..');
const REPO = resolve(PACKAGE, '..', '..');
const CLOSURE = join(REPO, 'backend-patches/live-bytes-181/20260921T1830Z',
                     'default-api-and-tenant-api-dist.tgz');
const GUARD_PATCHER = join(PACKAGE, 'patch_queue_scope_guard.py');
const SERIES_PATCHER = join(PACKAGE, 'patch_tenant_queue_series_scope.py');
const ROLLBACK = join(PACKAGE, 'rollback-queue-scope-guard.sh');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  if (String(actual) === String(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${name}\n  expected ${expected}\n  actual   ${actual}`); }
};
const ok = (name, condition) => {
  if (condition) passed += 1;
  else { failed += 1; console.error(`FAIL ${name}`); }
};

if (!existsSync(CLOSURE)) {
  console.error(`COULD NOT RUN: the dated dist closure is not on this disk:\n  ${CLOSURE}`);
  process.exit(2);
}

const md5 = (p) => createHash('md5').update(readFileSync(p)).digest('hex');
const walk = (dir, base = dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(relative(base, full));
  }
  return out;
};
const treeprint = (dir) => createHash('md5')
  .update(walk(dir).sort().map((rel) => `${md5(join(dir, rel))}  ${rel}`).join('\n'))
  .digest('hex');
const jsprint = (dir) => createHash('md5')
  .update(walk(dir).filter((r) => r.endsWith('.js')).sort()
    .map((rel) => `${md5(join(dir, rel))}  ${rel}`).join('\n'))
  .digest('hex');

const TMP = mkdtempSync(join(tmpdir(), 'cc-authz-lifecycle-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

/* One unpack, then cheap copies of the six files this package touches plus the
   seventh the series patcher does. A whole-dist copy per section is 700 files
   of churn for nothing. */
const BASE = join(TMP, 'base');
mkdirSync(BASE, { recursive: true });
const untar = spawnSync('tar', ['-xzf', CLOSURE, '-C', BASE], { encoding: 'utf8' });
is('the dated dist closure unpacks', untar.status, 0);

const TARGETS = [
  'constants/workdayPermissions.js',
  'middlewares/WorkdayPermissionGuard.js',
  'routers/callQueueRoute.js',
  'routers/tenantRoute.js',
  'routers/TenantRouter/tenantQueueAlerts.js',
  'routers/campaignRoute.js',
  'controllers/Tenant/TenantController.js',
];
/* The guard patcher also reads helpers/permissionTree.js at run time through
   the routes it edits; the replica carries the whole dist, so copy what the
   patchers and `node --check` need and nothing else. */
const EXTRA = ['helpers/permissionTree.js'];
const SRC = join(BASE, 'default-api/dist');

let seq = 0;
const replica = () => {
  const dir = join(TMP, `r${seq++}`);
  for (const rel of [...TARGETS, ...EXTRA]) {
    const dst = join(dir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(join(SRC, rel), dst);
  }
  return dir;
};

const py = (patcher, args) => spawnSync('python3', [patcher, ...args], { encoding: 'utf8' });
const sh = (args) => spawnSync('bash', [ROLLBACK, ...args], { encoding: 'utf8' });

const PRISTINE = {
  'constants/workdayPermissions.js': '20fd43c75401a8d029c4a5ac20489132',
  'middlewares/WorkdayPermissionGuard.js': '0eb09c61fb9004fa7c607b3429a58760',
  'routers/callQueueRoute.js': 'e409dee03a3ed6bf5bbe3fd772c090f4',
  'routers/tenantRoute.js': '37524bfa48a28e9d5a3dd9634c81bb16',
  'routers/TenantRouter/tenantQueueAlerts.js': 'b5327ef17d7b2c20e2b63a9b10959c45',
  'routers/campaignRoute.js': 'f3cf7e797ca65c9f4fb43af2f0edc07a',
  'controllers/Tenant/TenantController.js': '11feac22cf68cb5936042a59c4bfab0f',
};

console.log('1. the replica is the bytes the pins name');
{
  for (const [rel, want] of Object.entries(PRISTINE)) {
    is(`${rel} is the live md5 the pin names`, md5(join(SRC, rel)), want);
  }
  /* THE CONTROL. The same comparison against bytes known to differ. */
  const planted = join(TMP, 'control.js');
  writeFileSync(planted, `${readFileSync(join(SRC, 'routers/campaignRoute.js'), 'utf8')}\n// planted\n`);
  ok('the control: an altered copy does NOT read as the pinned md5',
     md5(planted) !== PRISTINE['routers/campaignRoute.js']);
}

console.log('2. the dry run is the default and writes nothing');
{
  const root = replica();
  const before = treeprint(root);
  const g = py(GUARD_PATCHER, ['--root', root]);
  is('queue-scope guard check exit 0', g.status, 0);
  is('and it wrote nothing at all', treeprint(root), before);
  const s = py(SERIES_PATCHER, ['--root', root]);
  is('queue-series scope check exit 0', s.status, 0);
  is('and it wrote nothing at all', treeprint(root), before);
}

console.log('3. --apply on the pinned bytes, with the backup in the same step');
const applied = replica();
{
  const g = py(GUARD_PATCHER, ['--root', applied, '--apply']);
  is('queue-scope guard apply exit 0', g.status, 0);
  ok('it names the position each file is in', /after c1-guard-dist e01|live on 181/.test(g.stdout));
  const s = py(SERIES_PATCHER, ['--root', applied, '--apply']);
  is('queue-series scope apply exit 0', s.status, 0);

  for (const rel of TARGETS) {
    const base = rel.split('/').pop();
    const folder = join(applied, dirname(rel));
    ok(`${rel} was backed up in the same step`,
       readdirSync(folder).some((n) => n.startsWith(`${base}.bak-queue`)));
    is(`node --check ${rel}`,
       spawnSync('node', ['--check', join(applied, rel)], { encoding: 'utf8' }).status, 0);
  }
  ok('WorkdayPermissionGuard.js carries MCM_QUEUE_SCOPE_V2',
     readFileSync(join(applied, 'middlewares/WorkdayPermissionGuard.js'), 'utf8')
       .includes('MCM_QUEUE_SCOPE_V2'));
  ok('TenantController.js carries MCM_QUEUE_SERIES_SCOPE_V1',
     readFileSync(join(applied, 'controllers/Tenant/TenantController.js'), 'utf8')
       .includes('MCM_QUEUE_SERIES_SCOPE_V1'));

  const afterJs = jsprint(applied);
  is('a second guard --apply exits 0', py(GUARD_PATCHER, ['--root', applied, '--apply']).status, 0);
  is('a second series --apply exits 0', py(SERIES_PATCHER, ['--root', applied, '--apply']).status, 0);
  is('neither moved a .js byte', jsprint(applied), afterJs);
}

console.log('4. the shared rollback returns every byte');
{
  const root = replica();
  const before = treeprint(root);
  is('guard apply exit 0', py(GUARD_PATCHER, ['--root', root, '--apply']).status, 0);
  is('series apply exit 0', py(SERIES_PATCHER, ['--root', root, '--apply']).status, 0);
  const check = sh(['--root', root]);
  is('rollback without --apply exits 0', check.status, 0);
  ok('and it says it wrote nothing', /Nothing was written/.test(check.stdout));
  const r = sh(['--apply', '--root', root]);
  is('rollback --apply exit 0', r.status, 0);
  for (const [rel, want] of Object.entries(PRISTINE)) {
    is(`${rel} is back on its pinned md5`, md5(join(root, rel)), want);
  }
  ok('the fingerprint can still tell the tree apart, because of the backups',
     treeprint(root) !== before);
}

console.log('5. a tree that is not a default-api dist is refused');
{
  const root = join(TMP, 'not-a-dist');
  mkdirSync(join(root, 'routers'), { recursive: true });
  writeFileSync(join(root, 'routers/somethingElse.js'), 'module.exports = {};\n');
  const before = treeprint(root);
  const g = py(GUARD_PATCHER, ['--root', root, '--apply']);
  is('the guard patcher refuses it with exit 3', g.status, 3);
  is('and wrote nothing', treeprint(root), before);
  ok('it names the target that is missing', /not present under/.test(g.stdout));
}

console.log('6. DRIFT: a target that has simply moved');
{
  const root = replica();
  /* campaignRoute.js has no successor in the order, so a file that is not on
     its pin can only have drifted. */
  const target = join(root, 'routers/campaignRoute.js');
  writeFileSync(target, `${readFileSync(target, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(root);
  const g = py(GUARD_PATCHER, ['--root', root, '--apply']);
  is('refused with exit 3', g.status, 3);
  is('the WHOLE tree is byte-for-byte what it was', treeprint(root), before);
  ok('it says DRIFT', /This is DRIFT/.test(g.stdout));
  ok('it does NOT say ORDERING', !/ORDERING mistake/.test(g.stdout));
  ok('it names the md5s it does accept', /live on 181, nothing applied/.test(g.stdout));
  ok('the FIRST target was not written',
     !readFileSync(join(root, 'constants/workdayPermissions.js'), 'utf8')
        .includes('MCM_QUEUE_KEYS_V1'));
  ok('no backup was written', walk(root).every((rel) => !rel.includes('.bak-queue')));
}

console.log('7. ORDERING: a target already carrying a later package\'s marker');
{
  const root = replica();
  /* A fixture, not a real e13 run: the point under test is the message this
     patcher gives when a successor's marker is already on the file. */
  const target = join(root, 'routers/tenantRoute.js');
  writeFileSync(target, `${readFileSync(target, 'utf8')}\n/*MCM_REPORT_PERMISSION_V1*/\n`);
  const before = treeprint(root);
  const g = py(GUARD_PATCHER, ['--root', root, '--apply']);
  is('refused with exit 3', g.status, 3);
  is('the WHOLE tree is byte-for-byte what it was', treeprint(root), before);
  ok('it says ORDERING', /This is an ORDERING mistake/.test(g.stdout));
  ok('it names the package that goes after this one',
     /c1-guard-dist e13 tenant-report-permission/.test(g.stdout));
  ok('it says do NOT regenerate the patcher', /Do NOT regenerate this patcher/.test(g.stdout));
  ok('it does NOT say DRIFT', !/This is DRIFT/.test(g.stdout));
}

console.log('8. the control for 6 and 7: the same replica, untampered');
{
  const root = replica();
  const before = treeprint(root);
  const g = py(GUARD_PATCHER, ['--root', root, '--apply']);
  is('accepted, exit 0', g.status, 0);
  ok('and the tree DID move', treeprint(root) !== before);
}

console.log('9. the series patcher is pinned too');
{
  const root = replica();
  const target = join(root, 'controllers/Tenant/TenantController.js');
  writeFileSync(target, `${readFileSync(target, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(root);
  const s = py(SERIES_PATCHER, ['--root', root, '--apply']);
  is('refused with exit 3', s.status, 3);
  is('and wrote nothing', treeprint(root), before);
  ok('it says DRIFT', /This is DRIFT/.test(s.stdout));

  /* THE CONTROL. */
  const control = replica();
  is('the control: the untampered file is accepted',
     py(SERIES_PATCHER, ['--root', control, '--apply']).status, 0);
}

console.log('10. one destroyed backup refuses the WHOLE rollback');
{
  const root = replica();
  is('guard apply exit 0', py(GUARD_PATCHER, ['--root', root, '--apply']).status, 0);
  is('series apply exit 0', py(SERIES_PATCHER, ['--root', root, '--apply']).status, 0);
  const patched = treeprint(root);

  /* The backup of the SEVENTH and LAST file in the rollback's list. A
     single-phase rollback restored the first six before ever reading it. */
  const folder = join(root, 'controllers/Tenant');
  const backup = readdirSync(folder)
    .find((n) => n.startsWith('TenantController.js.bak-queueseries-'));
  ok('the backup to destroy is there', Boolean(backup));
  const saved = readFileSync(join(folder, backup));
  unlinkSync(join(folder, backup));

  const r = sh(['--apply', '--root', root]);
  ok('the rollback refuses', r.status !== 0);
  ok('it says phase two was never reached', /PHASE TWO WAS NOT REACHED/.test(r.stdout));
  ok('workdayPermissions.js - the FIRST file - still carries its marker',
     readFileSync(join(root, 'constants/workdayPermissions.js'), 'utf8')
       .includes('MCM_QUEUE_KEYS_V1'));
  ok('tenantRoute.js still carries its marker',
     readFileSync(join(root, 'routers/tenantRoute.js'), 'utf8').includes('MCM_QUEUE_SCOPE_V2'));

  writeFileSync(join(folder, backup), saved);
  is('with the backup put back, nothing else had moved', treeprint(root), patched);
  /* THE CONTROL: the same rollback, undamaged, must work. */
  is('the control: the undamaged rollback exits 0', sh(['--apply', '--root', root]).status, 0);
  for (const [rel, want] of Object.entries(PRISTINE)) {
    is(`${rel} is back`, md5(join(root, rel)), want);
  }
}

console.log(`\ncontact-center-authz lifecycle: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
