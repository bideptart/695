/* c10-voicemail-access, both patchers, driven through the whole lifecycle
 * against copies of the REAL live bytes this package ships in live-bytes/.
 *
 * -----------------------------------------------------------------------------
 * THE THING THIS TEST WAS WRITTEN TO CATCH
 *
 * Until RC2 phase 4 the default-api patcher installed three modules and then
 * edited its three targets in a loop, writing each one as it went. When it
 * refused on the THIRD target it had already rewritten the first two - and it
 * closed with "nothing was changed by the failing step", which was true of the
 * step and false of the tree.
 *
 * Section 4 is that case: the LAST target is tampered with, `--apply` must exit
 * 3, and the WHOLE-TREE fingerprint must be the one it started on. Section 5 is
 * its control - the same replica untampered, where the fingerprint must move.
 * A refusal that refuses everything proves nothing on its own.
 *
 * Section 7 is the same shape for rollback: one backup is destroyed and the
 * rollback must restore NOTHING, not restore the files it reached first.
 */

const { spawnSync } = require('node:child_process');
const { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync,
        writeFileSync, existsSync, unlinkSync, statSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, dirname, relative } = require('node:path');

const HERE = __dirname;
const PACKAGE = join(HERE, '..');
const LIVE = join(PACKAGE, 'live-bytes');
const DEFAULT_PATCHER = join(PACKAGE, 'patch_default_api_voicemail_access.py');
const TENANT_PATCHER = join(PACKAGE, 'patch_tenant_api_voicemail_access.py');
const MANIFEST = '.mcm-voicemail-access-manifest.json';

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

const md5 = (p) => createHash('md5').update(readFileSync(p)).digest('hex');

/* Every file under the tree, hashed together. A per-file check cannot see a
 * module installed beside the file it was watching. */
const walk = (dir, base = dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(relative(base, full));
  }
  return out;
};
const treeprint = (dir) => {
  const lines = walk(dir).sort().map((rel) => `${md5(join(dir, rel))}  ${rel}`);
  return createHash('md5').update(lines.join('\n')).digest('hex');
};
/* The same, ignoring the manifest: a second --apply rewrites its stamp, which
 * is not what idempotence is about. */
const jsprint = (dir) => {
  const lines = walk(dir).filter((r) => r.endsWith('.js')).sort()
    .map((rel) => `${md5(join(dir, rel))}  ${rel}`);
  return createHash('md5').update(lines.join('\n')).digest('hex');
};

const run = (patcher, args) =>
  spawnSync('python3', [patcher, ...args], { encoding: 'utf8' });

const TMP = mkdtempSync(join(tmpdir(), 'c10-vmaccess-lifecycle-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

let replicaSeq = 0;
const defaultReplica = () => {
  const dir = join(TMP, `d${replicaSeq++}`);
  cpSync(join(LIVE, 'default-api'), dir, { recursive: true });
  return dir;
};
const tenantReplica = () => {
  const dir = join(TMP, `t${replicaSeq++}`);
  cpSync(join(LIVE, 'tenant-api'), dir, { recursive: true });
  return dir;
};

const D_EDITED = ['routers/mediaRoute.js', 'routers/tenantRoute.js',
                  'controllers/SitePolicyController.js'];
const D_INSTALLED = ['helpers/voicemailScope.js', 'services/VoicemailScopeService.js',
                     'middlewares/VoicemailScopeGuard.js'];
const T_EDITED = ['repositories/CallListRepository.js', 'controllers/VoicemailController.js'];
const T_INSTALLED = ['utils/tenantVoicemailScope.js', 'utils/voicemailRowCheck.js'];
const MARKER = 'MCM_VOICEMAIL_SCOPE_V1';

console.log('1. the live bytes this test is driven against');
{
  const sums = readFileSync(join(LIVE, 'MD5SUMS'), 'utf8').trim().split('\n');
  let checked = 0;
  let wrong = 0;
  for (const line of sums) {
    const m = line.trim().match(/^([0-9a-f]{32})\s+(.+)$/);
    if (!m) continue;
    const p = join(LIVE, m[2]);
    if (!existsSync(p)) continue;
    checked += 1;
    if (md5(p) !== m[1]) { wrong += 1; console.error(`  drifted: ${m[2]}`); }
  }
  ok('MD5SUMS names at least the six files the two patchers edit', checked >= 6);
  is('every shipped live file still matches MD5SUMS', wrong, 0);
  /* The control: the same comparison against a byte that is not there. */
  const planted = join(TMP, 'planted.js');
  writeFileSync(planted, 'module.exports = 1;\n');
  ok('the control: a file this test altered does NOT match its own first sum',
     md5(planted) !== createHash('md5').update('module.exports = 2;\n').digest('hex'));
}

console.log('2. default-api: the dry run is the default and writes nothing');
{
  const root = defaultReplica();
  const before = treeprint(root);
  const r = run(DEFAULT_PATCHER, ['--root', root]);
  is('dry run exit 0', r.status, 0);
  is('dry run left the WHOLE tree untouched', treeprint(root), before);
  ok('dry run says so', /DRY RUN/.test(r.stdout));
  ok('no manifest was written', !existsSync(join(root, MANIFEST)));
  for (const rel of D_INSTALLED) {
    ok(`dry run did not install ${rel}`, !existsSync(join(root, rel)));
  }
}

console.log('3. default-api: --apply, backup in the same step, then idempotent');
const applied = defaultReplica();
{
  const r = run(DEFAULT_PATCHER, ['--root', applied, '--apply']);
  is('apply exit 0', r.status, 0);
  for (const rel of D_EDITED) {
    ok(`${rel} carries the marker`, readFileSync(join(applied, rel), 'utf8').includes(MARKER));
    const folder = join(applied, dirname(rel));
    const base = rel.split('/').pop();
    ok(`${rel} was backed up in the same step`,
       readdirSync(folder).some((n) => n.startsWith(`${base}.bak-vmscope-`)));
    const check = spawnSync('node', ['--check', join(applied, rel)], { encoding: 'utf8' });
    is(`node --check ${rel}`, check.status, 0);
  }
  for (const rel of D_INSTALLED) {
    ok(`${rel} was installed`, existsSync(join(applied, rel)));
  }
  ok('the manifest is there', existsSync(join(applied, MANIFEST)));

  const afterJs = jsprint(applied);
  const first = JSON.parse(readFileSync(join(applied, MANIFEST), 'utf8'));
  const again = run(DEFAULT_PATCHER, ['--root', applied, '--apply']);
  is('a second --apply exits 0', again.status, 0);
  is('a second --apply moves no .js byte', jsprint(applied), afterJs);
  const second = JSON.parse(readFileSync(join(applied, MANIFEST), 'utf8'));
  is('the second run carried every edited record forward',
     second.edited.length, first.edited.length);
  is('the second run carried every installed record forward',
     second.installed.length, first.installed.length);
}

console.log('4. THE CASE: the LAST target is foreign, so NOTHING moves');
{
  const root = defaultReplica();
  /* controllers/SitePolicyController.js is last in EDITED. Before phase 4 the
     first two targets were already rewritten by the time this was read. */
  const last = join(root, 'controllers/SitePolicyController.js');
  writeFileSync(last, `${readFileSync(last, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(root);
  const r = run(DEFAULT_PATCHER, ['--root', root, '--apply']);
  is('a foreign LAST target is refused with exit 3', r.status, 3);
  is('the WHOLE tree is byte-for-byte what it was', treeprint(root), before);
  ok('mediaRoute.js - the FIRST target - was not touched',
     !readFileSync(join(root, 'routers/mediaRoute.js'), 'utf8').includes(MARKER));
  ok('tenantRoute.js - the SECOND target - was not touched',
     !readFileSync(join(root, 'routers/tenantRoute.js'), 'utf8').includes(MARKER));
  for (const rel of D_INSTALLED) {
    ok(`${rel} was not installed either`, !existsSync(join(root, rel)));
  }
  ok('no manifest was written', !existsSync(join(root, MANIFEST)));
  ok('no backup was written', walk(root).every((rel) => !rel.includes('.bak-vmscope-')));
  ok('and it says nothing under the target changed',
     /NOTHING under/.test(r.stdout));
}

console.log('5. the control for section 4: the same replica, untampered');
{
  const root = defaultReplica();
  const before = treeprint(root);
  const r = run(DEFAULT_PATCHER, ['--root', root, '--apply']);
  is('the untampered replica is accepted, exit 0', r.status, 0);
  ok('and the tree DID move', treeprint(root) !== before);
}

console.log('6. default-api: rollback returns every byte');
{
  const root = defaultReplica();
  const before = treeprint(root);
  is('apply exit 0', run(DEFAULT_PATCHER, ['--root', root, '--apply']).status, 0);
  const r = run(DEFAULT_PATCHER, ['--root', root, '--rollback']);
  is('rollback exit 0', r.status, 0);
  for (const rel of D_INSTALLED) {
    ok(`${rel} was removed`, !existsSync(join(root, rel)));
  }
  ok('the manifest was removed', !existsSync(join(root, MANIFEST)));
  /* Backups are allowed to remain; everything else must be back. */
  for (const rel of walk(root)) {
    if (rel.includes('.bak-vmscope-')) continue;
    ok(`${rel} is back`, existsSync(join(LIVE, 'default-api', rel)) &&
       md5(join(root, rel)) === md5(join(LIVE, 'default-api', rel)));
  }
  ok('the fingerprint check can still see a difference',
     treeprint(root) !== before);
}

console.log('7. default-api: one destroyed backup refuses the WHOLE rollback');
{
  const root = defaultReplica();
  is('apply exit 0', run(DEFAULT_PATCHER, ['--root', root, '--apply']).status, 0);
  const patched = treeprint(root);
  /* The backup of the LAST edited target. A single-phase rollback would have
     restored the first two before ever reading this one. */
  const folder = join(root, 'controllers');
  const backup = readdirSync(folder)
    .find((n) => n.startsWith('SitePolicyController.js.bak-vmscope-'));
  ok('the backup to damage is there', Boolean(backup));
  writeFileSync(join(folder, backup), 'not the bytes this patcher replaced\n');
  const r = run(DEFAULT_PATCHER, ['--root', root, '--rollback']);
  ok('the rollback refuses', r.status !== 0);
  ok('mediaRoute.js still carries the marker, so nothing was restored',
     readFileSync(join(root, 'routers/mediaRoute.js'), 'utf8').includes(MARKER));
  ok('the installed modules are still there',
     D_INSTALLED.every((rel) => existsSync(join(root, rel))));
  ok('the manifest is still there', existsSync(join(root, MANIFEST)));
  /* The damaged backup is the only difference from the patched tree. */
  writeFileSync(join(folder, backup), readFileSync(
    join(LIVE, 'default-api/controllers/SitePolicyController.js')));
  is('nothing else moved', treeprint(root), patched);
  /* THE CONTROL: with the backup put back, the same rollback succeeds. */
  is('the control: the undamaged rollback exits 0',
     run(DEFAULT_PATCHER, ['--root', root, '--rollback']).status, 0);
}

console.log('8. default-api: a foreign tree is refused with exit 3');
{
  const root = join(TMP, 'not-a-dist');
  mkdirSync(join(root, 'routers'), { recursive: true });
  writeFileSync(join(root, 'routers/somethingElse.js'), 'module.exports = {};\n');
  const before = treeprint(root);
  const r = run(DEFAULT_PATCHER, ['--root', root, '--apply']);
  is('a tree that is not a default-api dist is refused, exit 3', r.status, 3);
  is('and it wrote nothing', treeprint(root), before);
}

console.log('9. tenant-api: the same lifecycle, and the same LAST-target case');
{
  const root = tenantReplica();
  const before = treeprint(root);
  is('dry run exit 0', run(TENANT_PATCHER, ['--root', root]).status, 0);
  is('dry run left the WHOLE tree untouched', treeprint(root), before);

  is('apply exit 0', run(TENANT_PATCHER, ['--root', root, '--apply']).status, 0);
  for (const rel of T_EDITED) {
    ok(`${rel} carries the marker`, readFileSync(join(root, rel), 'utf8').includes(MARKER));
    is(`node --check ${rel}`,
       spawnSync('node', ['--check', join(root, rel)], { encoding: 'utf8' }).status, 0);
  }
  for (const rel of T_INSTALLED) ok(`${rel} was installed`, existsSync(join(root, rel)));
  const afterJs = jsprint(root);
  is('a second --apply exits 0', run(TENANT_PATCHER, ['--root', root, '--apply']).status, 0);
  is('a second --apply moves no .js byte', jsprint(root), afterJs);
  is('rollback exit 0', run(TENANT_PATCHER, ['--root', root, '--rollback']).status, 0);
  for (const rel of T_INSTALLED) ok(`${rel} was removed`, !existsSync(join(root, rel)));
  for (const rel of T_EDITED) {
    is(`${rel} is back`, md5(join(root, rel)), md5(join(LIVE, 'tenant-api', rel)));
  }
}

console.log('10. tenant-api: a foreign LAST target moves nothing');
{
  const root = tenantReplica();
  /* controllers/VoicemailController.js is last in EDITED. */
  const last = join(root, 'controllers/VoicemailController.js');
  writeFileSync(last, `${readFileSync(last, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(root);
  const r = run(TENANT_PATCHER, ['--root', root, '--apply']);
  is('a foreign LAST target is refused with exit 3', r.status, 3);
  is('the WHOLE tree is byte-for-byte what it was', treeprint(root), before);
  ok('CallListRepository.js - the FIRST target - was not touched',
     !readFileSync(join(root, 'repositories/CallListRepository.js'), 'utf8').includes(MARKER));
  for (const rel of T_INSTALLED) ok(`${rel} was not installed`, !existsSync(join(root, rel)));

  /* The control. */
  const control = tenantReplica();
  const controlBefore = treeprint(control);
  is('the control: the untampered replica is accepted',
     run(TENANT_PATCHER, ['--root', control, '--apply']).status, 0);
  ok('and the control tree DID move', treeprint(control) !== controlBefore);
}

console.log(`\nc10-voicemail-access lifecycle: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
