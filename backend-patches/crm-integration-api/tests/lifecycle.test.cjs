/* crm-integration-api: both patchers and both rollbacks, driven through the
 * whole lifecycle against copies of the live bundle read from 181.
 *
 * -----------------------------------------------------------------------------
 * THE THING THIS TEST WAS WRITTEN TO CATCH
 *
 * Until RC2 phase 4 neither patcher carried an md5 pin. Each checked its own
 * anchors and a control string and then edited whatever bundle it was pointed
 * at. Section 5 is the refusal that closes it, and section 6 is its control -
 * a refusal that refuses everything proves nothing.
 *
 * The two are documented as ORDER-INDEPENDENT. Section 4 is what turns that
 * from a claim into a measurement: BOTH orders are run and both must land on
 * the same final md5. Both starting positions are in both pins, so neither
 * order refuses.
 *
 * Both rollbacks restored first and proved afterwards, and the owner-scope one
 * wrote its parse probe beside the live bundle. Section 7 destroys a backup and
 * requires that nothing is restored.
 *
 * Nothing here contacts a host. The bundle is the dated read-only copy of 181
 * already in this branch.
 */

const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
        existsSync, unlinkSync, copyFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, relative, resolve } = require('node:path');

const PACKAGE = join(__dirname, '..');
const REPO = resolve(PACKAGE, '..', '..');
const LIVE = join(REPO, 'backend-patches/live-bytes-181/20260921T1806Z',
                  'var/www/prod/crm-integration-api/dist/src/index.js');
const OWNER = join(PACKAGE, 'patch_crm_owner_scope.py');
const HEALTH = join(PACKAGE, 'patch_integration_health.py');
const RB_OWNER = join(PACKAGE, 'rollback-crm-owner-scope.sh');
const RB_HEALTH = join(PACKAGE, 'rollback-integration-health.sh');

const LIVE_MD5 = '7039913a66eff03573243950c20b8c16';
const AFTER_OWNER = '19220599d969393feb522ba5621e6c12';
const AFTER_HEALTH = 'e3fcad32bbc81fc2a04d3fc0c1de2402';
const AFTER_BOTH = '7100483292c41b67ca66a020a664300d';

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

if (!existsSync(LIVE)) {
  console.error(`COULD NOT RUN: the dated live bundle is not on this disk:\n  ${LIVE}`);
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

const TMP = mkdtempSync(join(tmpdir(), 'crm-lifecycle-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

let seq = 0;
/* Each replica is its own DIRECTORY, so the whole-tree fingerprint sees a
   backup or a stray probe appearing beside the bundle, not only the bundle. */
const replica = () => {
  const dir = join(TMP, `r${seq++}`);
  mkdirSync(dir, { recursive: true });
  copyFileSync(LIVE, join(dir, 'index.js'));
  return dir;
};

const owner = (dir, args) =>
  spawnSync('python3', [OWNER, '--target', join(dir, 'index.js'), ...args], { encoding: 'utf8' });
const health = (dir, args) =>
  spawnSync('python3', [HEALTH, '--path', join(dir, 'index.js'), ...args], { encoding: 'utf8' });
const rbOwner = (dir, args) =>
  spawnSync('bash', [RB_OWNER, ...args],
            { encoding: 'utf8', env: { ...process.env, TARGET: join(dir, 'index.js') } });
const rbHealth = (dir, args) =>
  spawnSync('bash', [RB_HEALTH, '--path', join(dir, 'index.js'), ...args], { encoding: 'utf8' });

console.log('1. the bundle is the bytes the pins name');
{
  is('the dated live bundle is the pinned md5', md5(LIVE), LIVE_MD5);
  const planted = join(TMP, 'control.js');
  writeFileSync(planted, `${readFileSync(LIVE, 'utf8')}\n// planted\n`);
  ok('the control: an altered copy does NOT read as the pinned md5',
     md5(planted) !== LIVE_MD5);
}

console.log('2. the dry run is the default and writes nothing');
{
  const dir = replica();
  const before = treeprint(dir);
  const o = owner(dir, []);
  is('owner-scope check exit 0', o.status, 0);
  is('and it wrote nothing anywhere beside the bundle', treeprint(dir), before);
  const h = health(dir, []);
  is('integration-health check exit 0', h.status, 0);
  is('and it wrote nothing anywhere beside the bundle', treeprint(dir), before);
}

console.log('3. --apply, backup in the same step, then idempotent');
{
  const dir = replica();
  const o = owner(dir, ['--apply']);
  is('owner-scope apply exit 0', o.status, 0);
  is('it lands on the measured md5', md5(join(dir, 'index.js')), AFTER_OWNER);
  ok('it names the position it started from', /live on 181, nothing applied/.test(o.stdout));
  ok('a backup was written in the same step',
     readdirSync(dir).some((n) => n.startsWith('index.js.bak-crmownerscope-')));
  is('node --check on the patched bundle',
     spawnSync('node', ['--check', join(dir, 'index.js')], { encoding: 'utf8' }).status, 0);

  const after = treeprint(dir);
  is('a second owner-scope --apply exits 0', owner(dir, ['--apply']).status, 0);
  is('and moves nothing at all', treeprint(dir), after);

  const h = health(dir, ['--apply']);
  is('integration-health apply exit 0', h.status, 0);
  is('it lands on the measured md5', md5(join(dir, 'index.js')), AFTER_BOTH);
  ok('a backup was written in the same step',
     readdirSync(dir).some((n) => n.startsWith('index.js.bak-integration-health-')));
  const both = treeprint(dir);
  is('a second integration-health --apply exits 0', health(dir, ['--apply']).status, 0);
  is('and moves nothing at all', treeprint(dir), both);
}

console.log('4. order-independence, MEASURED rather than claimed');
{
  const a = replica();
  is('owner then health: owner exit 0', owner(a, ['--apply']).status, 0);
  is('  after owner-scope', md5(join(a, 'index.js')), AFTER_OWNER);
  is('owner then health: health exit 0', health(a, ['--apply']).status, 0);
  is('  after both', md5(join(a, 'index.js')), AFTER_BOTH);

  const b = replica();
  is('health then owner: health exit 0', health(b, ['--apply']).status, 0);
  is('  after health', md5(join(b, 'index.js')), AFTER_HEALTH);
  is('health then owner: owner exit 0', owner(b, ['--apply']).status, 0);
  is('  after both', md5(join(b, 'index.js')), AFTER_BOTH);

  is('the two orders land on the same bytes',
     md5(join(a, 'index.js')), md5(join(b, 'index.js')));
}

console.log('5. DRIFT: a bundle that is in neither pinned position');
{
  for (const [label, run, dir] of [
    ['owner-scope', owner, replica()],
    ['integration-health', health, replica()],
  ]) {
    const file = join(dir, 'index.js');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n// a byte nobody in this programme wrote\n`);
    const before = treeprint(dir);
    const r = run(dir, ['--apply']);
    is(`${label} refuses with exit 3`, r.status, 3);
    is(`${label} wrote nothing`, treeprint(dir), before);
    ok(`${label} says DRIFT`, /This is DRIFT/.test(r.stdout));
    ok(`${label} names both positions it accepts`,
       /live on 181, nothing applied/.test(r.stdout));
  }
}

console.log('6. the control for 5: the same bundle, untampered');
{
  const dir = replica();
  is('owner-scope accepts it', owner(dir, ['--apply']).status, 0);
  const other = replica();
  is('integration-health accepts it', health(other, ['--apply']).status, 0);
}

console.log('7. both rollbacks, and a destroyed backup that must refuse');
{
  const dir = replica();
  is('owner apply exit 0', owner(dir, ['--apply']).status, 0);
  is('health apply exit 0', health(dir, ['--apply']).status, 0);

  const check = rbHealth(dir, []);
  is('health rollback without --apply exits 0', check.status, 0);
  ok('and it says it would restore', /WOULD RESTORE/.test(check.stdout));
  is('it did not restore anything', md5(join(dir, 'index.js')), AFTER_BOTH);

  /* Destroy the health backup. Phase one must find it before anything moves. */
  const backup = readdirSync(dir).find((n) => n.startsWith('index.js.bak-integration-health-'));
  ok('the backup to damage is there', Boolean(backup));
  const saved = readFileSync(join(dir, backup));
  writeFileSync(join(dir, backup), 'this is not a javascript bundle {{{\n');
  const damaged = rbHealth(dir, ['--apply']);
  ok('the rollback refuses', damaged.status !== 0);
  is('and the bundle is untouched', md5(join(dir, 'index.js')), AFTER_BOTH);
  ok('no probe was left beside the bundle',
     !readdirSync(dir).some((n) => n.includes('checkme') || n === 'probe.js'));

  writeFileSync(join(dir, backup), saved);
  /* THE CONTROL: undamaged, the same rollback works, in exact reverse. */
  is('the control: health rollback exits 0', rbHealth(dir, ['--apply']).status, 0);
  is('the bundle is back at the owner-scope position',
     md5(join(dir, 'index.js')), AFTER_OWNER);
  is('owner rollback exits 0', rbOwner(dir, ['--apply']).status, 0);
  is('the bundle is back on the live md5', md5(join(dir, 'index.js')), LIVE_MD5);
  ok('no probe was left beside the bundle',
     !readdirSync(dir).some((n) => n.includes('checkme') || n === 'probe.js'));
}

console.log('8. a file that is not this bundle at all is refused');
{
  const dir = replica();
  const file = join(dir, 'index.js');
  writeFileSync(file, 'module.exports = {};\n');
  const before = treeprint(dir);
  const o = owner(dir, ['--apply']);
  is('owner-scope refuses it, exit 3', o.status, 3);
  is('and wrote nothing', treeprint(dir), before);
  ok('it names the control string it could not find',
     /control string is absent/.test(o.stdout));
}

console.log(`\ncrm-integration-api lifecycle: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
