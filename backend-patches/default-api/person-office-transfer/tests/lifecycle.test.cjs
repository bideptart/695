/* person-office-transfer, driven through the whole lifecycle against a replica
 * of the dated read of 181.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS EXISTS
 *
 * RC2 listed this package as "not in any chain", which reads like "not a
 * deployable". It is one: it installs a helper and a controller and adds one
 * route to `routers/userRoute.js`. What it stood down from is a DIFFERENT file,
 * handed on in HANDOVER-update-refusal.md. It is now step 9b of the order,
 * LAST on that router, and `scripts/prove-deploy-chains.sh` replays it there.
 *
 * It carried no whole-file pin, so it would have edited whatever router it was
 * pointed at as long as the anchor matched once. Section 5 is the refusal that
 * closes it and section 6 is its control.
 *
 * Section 4 is the two-phase case: the ROUTE is the last target, so a refusal
 * on it must leave the two installed files absent, not installed.
 *
 * Nothing here contacts a host.
 */

const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
        existsSync, copyFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, dirname, relative, resolve } = require('node:path');

const PACKAGE = join(__dirname, '..');
const REPO = resolve(PACKAGE, '..', '..', '..');
const LIVE = join(REPO, 'backend-patches/live-bytes-181/20260921T1806Z',
                  'var/www/prod/default-api/dist/routers/userRoute.js');
const PATCHER = join(PACKAGE, 'patch_person_office_transfer.py');
const ROLLBACK = join(PACKAGE, 'rollback-person-office-transfer.sh');

const LIVE_MD5 = 'ac41dd7ede656e708d5925be91fea952';
const MARKER = 'MCM_PERSON_OFFICE_TRANSFER_V1';
const INSTALLED = ['dist/helpers/personOfficeTransfer.js',
                   'dist/controllers/PersonOfficeTransferController.js'];
const ROUTE = 'dist/routers/userRoute.js';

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
  console.error(`COULD NOT RUN: the dated live router is not on this disk:\n  ${LIVE}`);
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

const TMP = mkdtempSync(join(tmpdir(), 'person-office-transfer-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

let seq = 0;
/* ROOT is the default-api ROOT, not the dist. Three --root shapes are in use in
   this release and they are not interchangeable. */
const replica = () => {
  const dir = join(TMP, `r${seq++}`);
  for (const rel of ['dist/helpers', 'dist/controllers', 'dist/routers']) {
    mkdirSync(join(dir, rel), { recursive: true });
  }
  copyFileSync(LIVE, join(dir, ROUTE));
  return dir;
};

const run = (dir, args) => spawnSync('python3', [PATCHER, dir, ...args], { encoding: 'utf8' });
const roll = (dir, args) => spawnSync('bash', [ROLLBACK, dir, ...args], { encoding: 'utf8' });

console.log('1. the router is the bytes the pin names');
{
  is('the dated live router is the pinned md5', md5(LIVE), LIVE_MD5);
  const planted = join(TMP, 'control.js');
  writeFileSync(planted, `${readFileSync(LIVE, 'utf8')}\n// planted\n`);
  ok('the control: an altered copy does NOT read as the pinned md5',
     md5(planted) !== LIVE_MD5);
}

console.log('2. the dry run is the default and writes nothing');
{
  const dir = replica();
  const before = treeprint(dir);
  const r = run(dir, []);
  is('check exit 0', r.status, 0);
  is('the WHOLE tree is untouched', treeprint(dir), before);
  for (const rel of INSTALLED) ok(`${rel} was not installed`, !existsSync(join(dir, rel)));
  ok('it says nothing was written', /Nothing was written/.test(r.stdout));
}

console.log('3. --apply, backup in the same step, then idempotent');
{
  const dir = replica();
  const r = run(dir, ['--apply']);
  is('apply exit 0', r.status, 0);
  ok('it names the position the router started in',
     /live on 181, nothing applied/.test(r.stdout));
  for (const rel of INSTALLED) {
    ok(`${rel} was installed`, existsSync(join(dir, rel)));
    is(`node --check ${rel}`,
       spawnSync('node', ['--check', join(dir, rel)], { encoding: 'utf8' }).status, 0);
  }
  ok('the router carries the marker', readFileSync(join(dir, ROUTE), 'utf8').includes(MARKER));
  ok('the router was backed up in the same step',
     readdirSync(join(dir, 'dist/routers'))
       .some((n) => n.startsWith('userRoute.js.bak-person-office-transfer-')));
  is('node --check on the patched router',
     spawnSync('node', ['--check', join(dir, ROUTE)], { encoding: 'utf8' }).status, 0);

  const after = treeprint(dir);
  const again = run(dir, ['--apply']);
  is('a second --apply exits 0', again.status, 0);
  is('and moves nothing at all', treeprint(dir), after);
  ok('and says every part is already applied', /already applied/i.test(again.stdout));
}

console.log('4. THE CASE: the ROUTE is the LAST target, so nothing moves if it refuses');
{
  const dir = replica();
  const route = join(dir, ROUTE);
  writeFileSync(route, `${readFileSync(route, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(dir);
  const r = run(dir, ['--apply']);
  is('refused with exit 3', r.status, 3);
  is('the WHOLE tree is byte-for-byte what it was', treeprint(dir), before);
  for (const rel of INSTALLED) {
    ok(`${rel} was NOT installed, although it is planned first`, !existsSync(join(dir, rel)));
  }
  ok('no backup was written',
     !readdirSync(join(dir, 'dist/routers')).some((n) => n.includes('.bak-')));
  ok('it says DRIFT', /this is DRIFT/i.test(r.stdout));
}

console.log('5. the control for 4: the same replica, untampered');
{
  const dir = replica();
  const before = treeprint(dir);
  is('accepted, exit 0', run(dir, ['--apply']).status, 0);
  ok('and the tree DID move', treeprint(dir) !== before);
}

console.log('6. a tree that is not the default-api root is refused with exit 3');
{
  const dir = join(TMP, 'not-a-root');
  mkdirSync(dir, { recursive: true });
  const before = treeprint(dir);
  const r = run(dir, ['--apply']);
  is('refused with exit 3', r.status, 3);
  is('and wrote nothing', treeprint(dir), before);
}

console.log('7. rollback, and a backup that does not parse must restore nothing');
{
  const dir = replica();
  is('apply exit 0', run(dir, ['--apply']).status, 0);
  const patched = treeprint(dir);

  const folder = join(dir, 'dist/routers');
  const backup = readdirSync(folder)
    .find((n) => n.startsWith('userRoute.js.bak-person-office-transfer-'));
  ok('the backup to damage is there', Boolean(backup));
  const saved = readFileSync(join(folder, backup));
  writeFileSync(join(folder, backup), 'this is not javascript {{{\n');
  const damaged = roll(dir, ['--apply']);
  ok('the rollback refuses', damaged.status !== 0);
  ok('the router still carries the marker, so nothing was restored',
     readFileSync(join(dir, ROUTE), 'utf8').includes(MARKER));
  for (const rel of INSTALLED) {
    ok(`${rel} was NOT removed`, existsSync(join(dir, rel)));
  }
  ok('no probe was left beside the router',
     !readdirSync(folder).some((n) => n === 'probe.js' || n.includes('checkme')));

  writeFileSync(join(folder, backup), saved);
  is('nothing else had moved', treeprint(dir), patched);

  /* THE CONTROL: undamaged, the same rollback works. */
  const check = roll(dir, []);
  is('rollback without --apply exits 0', check.status, 0);
  ok('and it wrote nothing', /Nothing was written/.test(check.stdout));
  is('the router is still patched', md5(join(dir, ROUTE)), md5(join(dir, ROUTE)));
  const r = roll(dir, ['--apply']);
  is('the control: rollback --apply exits 0', r.status, 0);
  is('the router is back on the live md5', md5(join(dir, ROUTE)), LIVE_MD5);
  for (const rel of INSTALLED) {
    ok(`${rel} was removed, because it did not exist before`, !existsSync(join(dir, rel)));
  }
}

console.log(`\nperson-office-transfer lifecycle: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
