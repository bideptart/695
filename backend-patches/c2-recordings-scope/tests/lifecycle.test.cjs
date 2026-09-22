/* c2-recordings-scope, the tenant-api half, driven through the whole lifecycle
 * against copies of the REAL live bytes — from BOTH accepted bases.
 *
 * -----------------------------------------------------------------------------
 * THE TWO THINGS THIS TEST WAS WRITTEN TO CATCH, both found on 22 September 2026
 *
 * DEFECT 1 — one anchor shape. `LIST_ANCHOR` was the whole `if (...)` line of
 * the call-list scope block, and that block occurs twice. An office developer
 * put a self-only clause in front of the SECOND copy at 11:55:26, so the anchor
 * matched once where the patcher wanted two, and c2's tenant half refused on
 * bytes that were otherwise perfectly patchable. Sections 3 and 4 drive both
 * bases end to end; section 4 also proves the peer's line comes out byte for
 * byte, and section 8 is the anchor arithmetic with its own negative control.
 *
 * DEFECT 2 — one phase. It installed three utils/ modules and rewrote
 * TenantAuthMiddleware.js and routers/api.js BEFORE it ever looked at the third
 * file, then closed with "nothing was changed by the failing step" — true of the
 * step, false of the tree. Sections 5 and 6 are that case at both positions the
 * failure can sit in: a foreign THIRD file and a foreign SECOND file, which is
 * the position the live refusal actually happened at. Section 7 is its control.
 */

const { spawnSync } = require('node:child_process');
const { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync,
        writeFileSync, existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, dirname, relative } = require('node:path');

const HERE = __dirname;
const PACKAGE = join(HERE, '..');
const REPO_ROOT = join(PACKAGE, '..', '..');
const PATCHER = join(PACKAGE, 'patch_tenant_api_recording_scope.py');
const BASE_018 = join(PACKAGE, 'live-bytes', 'tenant-api');
/* The dated read of 181 the deployer took at 14:29 on 22 September. Only the
   files that moved are in it; everything else comes from the base above. */
const READ_1429 = join(REPO_ROOT, 'backend-patches', 'live-bytes-181',
                       '20260922T1429Z', 'tenant-api');
const DIST_1429 = join(READ_1429, 'var', 'www', 'prod', 'tenant-api', 'dist');
const MANIFEST = '.mcm-recording-scope-manifest.json';
const MARKER = 'MCM_RECORDING_SCOPE_V1';

/* The measured ladder. Every one of these was read off a real run against a
   copy of the named base, never computed by hand. */
const LADDER = {
  '018c9bfc': {
    'repositories/CallListRepository.js':
      ['018c9bfc17970ce8bdbe86dd783aca03', 'a9e890a5881c1315c8e3dd556f8ee7bb'],
    'middlewares/TenantAuthMiddleware.js':
      ['c163590ec9ebda5265fe1082d3ba325c', 'c705f6172fc8ebed4c8f09999d2977ad'],
    'routers/api.js':
      ['aeb73ddae0b79504cbbef0cb0e0af088', 'edba087d14e253239ab75f565666dc10'],
  },
  'c5ed107e': {
    'repositories/CallListRepository.js':
      ['c5ed107eacb8cbc37483487ca08c39cb', '553a7345796bb2bb8bfd05d8f7615ee3'],
    'middlewares/TenantAuthMiddleware.js':
      ['c163590ec9ebda5265fe1082d3ba325c', 'c705f6172fc8ebed4c8f09999d2977ad'],
    'routers/api.js':
      ['aeb73ddae0b79504cbbef0cb0e0af088', 'edba087d14e253239ab75f565666dc10'],
  },
};
const EDITED = ['middlewares/TenantAuthMiddleware.js',
                'repositories/CallListRepository.js',
                'routers/api.js'];
const INSTALLED = ['utils/recordingScope.js', 'utils/tenantRecordingScope.js',
                   'utils/recordingRowHandler.js'];
/* The peer's line, kept here in full so a change to it fails this test rather
   than passing quietly. */
const PEER_LINE = '            if ((request && request.self_only === true) || '
  + '(0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {';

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

const walk = (dir, base = dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(relative(base, full));
  }
  return out;
};
/* Every file under the tree, hashed together. A per-file check cannot see a
 * module installed beside the file it was watching — which is exactly what
 * defect 2 did. */
const treeprint = (dir) => {
  const lines = walk(dir).sort().map((rel) => `${md5(join(dir, rel))}  ${rel}`);
  return createHash('md5').update(lines.join('\n')).digest('hex');
};
/* The same, .js only: a second --apply rewrites the manifest stamp, which is
 * not what idempotence is about. */
const jsprint = (dir) => {
  const lines = walk(dir).filter((r) => r.endsWith('.js')).sort()
    .map((rel) => `${md5(join(dir, rel))}  ${rel}`);
  return createHash('md5').update(lines.join('\n')).digest('hex');
};

const run = (args) => spawnSync('python3', [PATCHER, ...args], { encoding: 'utf8' });

/* A missing or unreadable manifest is a failure to report, never a crash that
   stops the rest of the run from testing anything. */
const manifestOf = (root) => {
  try { return JSON.parse(readFileSync(join(root, MANIFEST), 'utf8')); }
  catch (error) { failed += 1; console.error(`FAIL ${MANIFEST} is readable: ${error.message}`);
                  return { edited: [], installed: [] }; }
};

const TMP = mkdtempSync(join(tmpdir(), 'c2-recscope-lifecycle-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

let seq = 0;
/* `which` is '018c9bfc' or 'c5ed107e'. The second is the first with the four
   files the 14:29 read of 181 carried laid over it. */
const replica = (which) => {
  const dir = join(TMP, `${which}-${seq++}`);
  cpSync(BASE_018, dir, { recursive: true });
  if (which === 'c5ed107e') {
    for (const rel of EDITED) cpSync(join(DIST_1429, rel), join(dir, rel));
  }
  for (const rel of EDITED) {
    const want = LADDER[which][rel][0];
    if (md5(join(dir, rel)) !== want) {
      console.error(`FAIL the ${which} replica is not on ${rel} = ${want}`);
      failed += 1;
    }
  }
  return dir;
};

console.log('1. the live bytes this test is driven against');
{
  const sums = readFileSync(join(PACKAGE, 'live-bytes', 'MD5SUMS'), 'utf8').trim().split('\n');
  let checked = 0;
  let wrong = 0;
  for (const line of sums) {
    const m = line.trim().match(/^([0-9a-f]{32})\s+(.+)$/);
    if (!m) continue;
    const p = join(PACKAGE, 'live-bytes', m[2]);
    if (!existsSync(p)) continue;
    checked += 1;
    if (md5(p) !== m[1]) { wrong += 1; console.error(`  drifted: ${m[2]}`); }
  }
  ok('MD5SUMS names at least the three tenant files this patcher edits', checked >= 3);
  is('every shipped live file still matches MD5SUMS', wrong, 0);

  /* The 14:29 read of 181 carries its own MD5SUMS, laid out as host paths. */
  const read = readFileSync(join(READ_1429, 'MD5SUMS'), 'utf8').trim().split('\n');
  let readChecked = 0;
  let readWrong = 0;
  for (const line of read) {
    const m = line.trim().match(/^([0-9a-f]{32})\s+(.+)$/);
    if (!m) continue;
    const p = join(READ_1429, m[2]);
    if (!existsSync(p)) continue;
    readChecked += 1;
    if (md5(p) !== m[1]) { readWrong += 1; console.error(`  drifted: ${m[2]}`); }
  }
  ok('the 14:29 read of 181 names at least five files', readChecked >= 5);
  is('every file in the 14:29 read still matches its own MD5SUMS', readWrong, 0);

  /* THE CONTROL. A comparison that matches everything matches nothing. */
  const planted = join(TMP, 'planted.js');
  writeFileSync(planted, 'module.exports = 1;\n');
  ok('the control: a file this test wrote does NOT match a different sum',
     md5(planted) !== createHash('md5').update('module.exports = 2;\n').digest('hex'));

  /* And the two bases really are one line apart. */
  const a = readFileSync(join(BASE_018, 'repositories/CallListRepository.js'), 'utf8').split('\n');
  const b = readFileSync(join(DIST_1429, 'repositories/CallListRepository.js'), 'utf8').split('\n');
  is('the two bases are the same number of lines', b.length, a.length);
  const differing = a.map((l, i) => (l === b[i] ? null : i)).filter((i) => i !== null);
  is('the two bases differ on exactly one line', differing.length, 1);
  is('and that line is the peer self_only clause', b[differing[0]], PEER_LINE);
}

console.log('2. the dry run is the default and writes nothing, on both bases');
for (const which of Object.keys(LADDER)) {
  const root = replica(which);
  const before = treeprint(root);
  const r = run(['--root', root]);
  is(`${which}: dry run exit 0`, r.status, 0);
  is(`${which}: dry run left the WHOLE tree untouched`, treeprint(root), before);
  ok(`${which}: dry run says so`, /DRY RUN/.test(r.stdout));
  ok(`${which}: no manifest was written`, !existsSync(join(root, MANIFEST)));
  for (const rel of INSTALLED) {
    ok(`${which}: dry run did not install ${rel}`, !existsSync(join(root, rel)));
  }
  /* --check is the same thing, said out loud. */
  const c = run(['--root', root, '--check']);
  is(`${which}: --check exit 0`, c.status, 0);
  is(`${which}: --check wrote nothing either`, treeprint(root), before);
  is(`${which}: --check and --apply together are refused`,
     run(['--root', root, '--check', '--apply']).status, 2);
}

console.log('3. base 018c9bfc: the ladder, the backups, and idempotence');
{
  const root = replica('018c9bfc');
  const r = run(['--root', root, '--apply']);
  is('apply exit 0', r.status, 0);
  for (const rel of EDITED) {
    const [, after] = LADDER['018c9bfc'][rel];
    is(`${rel} lands on the measured md5`, md5(join(root, rel)), after);
    ok(`${rel} carries the marker`, readFileSync(join(root, rel), 'utf8').includes(MARKER));
    const folder = join(root, dirname(rel));
    const base = rel.split('/').pop();
    ok(`${rel} was backed up in the same step`,
       readdirSync(folder).some((n) => n.startsWith(`${base}.bak-recscope-`)));
    is(`node --check ${rel}`,
       spawnSync('node', ['--check', join(root, rel)], { encoding: 'utf8' }).status, 0);
  }
  for (const rel of INSTALLED) ok(`${rel} was installed`, existsSync(join(root, rel)));
  ok('the manifest is there', existsSync(join(root, MANIFEST)));

  /* a9e890a5 is the value the PRE-FIX patcher produced and the value
     c10-voicemail-access pins as its post-c2 position. The two-shape anchor
     must not have moved the old base by one byte. */
  is('the old base still lands where c10 pins it',
     md5(join(root, 'repositories/CallListRepository.js')),
     'a9e890a5881c1315c8e3dd556f8ee7bb');

  const afterJs = jsprint(root);
  const first = manifestOf(root);
  const again = run(['--root', root, '--apply']);
  is('a second --apply exits 0', again.status, 0);
  is('a second --apply moves no .js byte', jsprint(root), afterJs);
  ok('and it says there was nothing to patch', /already patched/.test(again.stdout));
  const second = manifestOf(root);
  is('the second run carried every edited record forward',
     second.edited.length, first.edited.length);
  is('the second run carried every installed record forward',
     second.installed.length, first.installed.length);
}

console.log('4. base c5ed107e: the same ladder, with the peer line kept byte for byte');
{
  const root = replica('c5ed107e');
  const r = run(['--root', root, '--apply']);
  is('apply exit 0', r.status, 0);
  ok('the log names the shapes it found', /plain x1, self_only x1/.test(r.stdout));
  for (const rel of EDITED) {
    const [, after] = LADDER['c5ed107e'][rel];
    is(`${rel} lands on the measured md5`, md5(join(root, rel)), after);
    is(`node --check ${rel}`,
       spawnSync('node', ['--check', join(root, rel)], { encoding: 'utf8' }).status, 0);
  }
  for (const rel of INSTALLED) ok(`${rel} was installed`, existsSync(join(root, rel)));

  const repo = readFileSync(join(root, 'repositories/CallListRepository.js'), 'utf8');
  const lines = repo.split('\n');
  is('the peer self_only line survives exactly once',
     lines.filter((l) => l === PEER_LINE).length, 1);
  is('both call-list blocks were narrowed',
     (repo.match(/supervisor reaches their contact centres/g) || []).length, 2);
  is('and the file carries four markers in all',
     (repo.match(new RegExp(MARKER, 'g')) || []).length, 4);

  /* The two patched outputs differ by the peer's line and nothing else. */
  const old = replica('018c9bfc');
  is('the old base applies too', run(['--root', old, '--apply']).status, 0);
  const a = readFileSync(join(old, 'repositories/CallListRepository.js'), 'utf8').split('\n');
  const differing = a.map((l, i) => (l === lines[i] ? null : i)).filter((i) => i !== null);
  is('the two patched files differ on exactly one line', differing.length, 1);
  is('and it is the peer line', lines[differing[0]], PEER_LINE);

  const afterJs = jsprint(root);
  is('a second --apply exits 0', run(['--root', root, '--apply']).status, 0);
  is('a second --apply moves no .js byte', jsprint(root), afterJs);
}

console.log('5. THE CASE: the THIRD target is foreign, so NOTHING moves');
for (const which of Object.keys(LADDER)) {
  const root = replica(which);
  /* routers/api.js is third and last in EDITED. Before this revision the two
     files ahead of it and all three utils/ modules were already written by the
     time it was read. */
  const third = join(root, 'routers/api.js');
  writeFileSync(third, `${readFileSync(third, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(root);
  const perFile = Object.fromEntries(walk(root).map((rel) => [rel, md5(join(root, rel))]));
  const r = run(['--root', root, '--apply']);
  ok(`${which}: a foreign THIRD target is refused, non-zero`, r.status !== 0);
  is(`${which}: and the exit code says foreign bytes, not a shape`, r.status, 3);
  is(`${which}: the WHOLE tree is byte-for-byte what it was`, treeprint(root), before);
  for (const [rel, want] of Object.entries(perFile)) {
    is(`${which}: ${rel} md5 before == after`, md5(join(root, rel)), want);
  }
  ok(`${which}: TenantAuthMiddleware.js - the FIRST target - was not touched`,
     !readFileSync(join(root, 'middlewares/TenantAuthMiddleware.js'), 'utf8').includes(MARKER));
  ok(`${which}: CallListRepository.js - the SECOND target - was not touched`,
     !readFileSync(join(root, 'repositories/CallListRepository.js'), 'utf8').includes(MARKER));
  for (const rel of INSTALLED) {
    ok(`${which}: ${rel} was not installed either`, !existsSync(join(root, rel)));
  }
  ok(`${which}: no manifest was written`, !existsSync(join(root, MANIFEST)));
  ok(`${which}: no backup was written`,
     walk(root).every((rel) => !rel.includes('.bak-recscope-')));
  ok(`${which}: and it says NOTHING under the root changed`, /NOTHING under/.test(r.stdout));
  ok(`${which}: and it does NOT say "nothing was changed by the failing step"`,
     !/failing step/.test(r.stdout));
}

console.log('6. the SECOND target foreign — the position the live refusal sat in');
{
  const root = replica('c5ed107e');
  const second = join(root, 'repositories/CallListRepository.js');
  writeFileSync(second, `${readFileSync(second, 'utf8')}\n// a byte nobody in this programme wrote\n`);
  const before = treeprint(root);
  const r = run(['--root', root, '--apply']);
  is('a foreign SECOND target is refused, exit 3', r.status, 3);
  is('the WHOLE tree is byte-for-byte what it was', treeprint(root), before);
  ok('the FIRST target was not written ahead of the refusal',
     !readFileSync(join(root, 'middlewares/TenantAuthMiddleware.js'), 'utf8').includes(MARKER));
  for (const rel of INSTALLED) ok(`${rel} was not installed`, !existsSync(join(root, rel)));
  ok('the refusal names both accepted bases', /018c9bfc/.test(r.stdout) && /c5ed107e/.test(r.stdout));
}

console.log('7. the control for 5 and 6: the same replicas, untampered');
for (const which of Object.keys(LADDER)) {
  const root = replica(which);
  const before = treeprint(root);
  is(`${which}: the untampered replica is accepted, exit 0`,
     run(['--root', root, '--apply']).status, 0);
  ok(`${which}: and the tree DID move`, treeprint(root) !== before);
  ok(`${which}: and all three utils/ modules arrived`,
     INSTALLED.every((rel) => existsSync(join(root, rel))));
}

console.log('8. the anchor arithmetic, with its own negative control');
{
  /* The fixed logic is "count both shapes, the TOTAL must be 2". Driven here
     against the patcher's own constants rather than by eye. */
  const script = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("p", ${JSON.stringify(PATCHER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
out = {}
for label, path in [("018c9bfc", ${JSON.stringify(join(BASE_018, 'repositories/CallListRepository.js'))}),
                    ("c5ed107e", ${JSON.stringify(join(DIST_1429, 'repositories/CallListRepository.js'))})]:
    text = open(path, encoding="utf-8").read()
    out[label] = {name: text.count(a) for name, a, _ in m.LIST_VARIANTS}
# the negative control: one block taken out, so the total is 1 and not 2
text = open(${JSON.stringify(join(DIST_1429, 'repositories/CallListRepository.js'))}, encoding="utf-8").read()
name, anchor, _ = m.LIST_VARIANTS[0]
out["one-removed"] = {"total": sum(text.replace(anchor, "", 1).count(a) for _, a, _ in m.LIST_VARIANTS)}
print(json.dumps(out))
`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
  is('the arithmetic probe ran', r.status, 0);
  const counts = JSON.parse(r.stdout || '{}');
  is('018c9bfc: two plain blocks', counts['018c9bfc'] && counts['018c9bfc'].plain, 2);
  is('018c9bfc: no self_only block', counts['018c9bfc'] && counts['018c9bfc'].self_only, 0);
  is('c5ed107e: one plain block', counts['c5ed107e'] && counts['c5ed107e'].plain, 1);
  is('c5ed107e: one self_only block', counts['c5ed107e'] && counts['c5ed107e'].self_only, 1);
  /* THE CONTROL. Counting that always returns 2 proves nothing. */
  is('the control: with one block removed the total is 1, not 2',
     counts['one-removed'] && counts['one-removed'].total, 1);
}

console.log('9. rollback returns every byte, on both bases');
for (const which of Object.keys(LADDER)) {
  const root = replica(which);
  const pristine = Object.fromEntries(walk(root).map((rel) => [rel, md5(join(root, rel))]));
  is(`${which}: apply exit 0`, run(['--root', root, '--apply']).status, 0);
  const r = run(['--root', root, '--rollback']);
  is(`${which}: rollback exit 0`, r.status, 0);
  for (const rel of INSTALLED) ok(`${which}: ${rel} was removed`, !existsSync(join(root, rel)));
  ok(`${which}: the manifest was removed`, !existsSync(join(root, MANIFEST)));
  for (const [rel, want] of Object.entries(pristine)) {
    is(`${which}: ${rel} is back`, md5(join(root, rel)), want);
  }
  for (const rel of EDITED) {
    ok(`${which}: ${rel} no longer carries the marker`,
       !readFileSync(join(root, rel), 'utf8').includes(MARKER));
  }
}

console.log('10. one destroyed backup refuses the WHOLE rollback');
{
  const root = replica('c5ed107e');
  is('apply exit 0', run(['--root', root, '--apply']).status, 0);
  const patched = treeprint(root);
  /* The backup of the LAST edited target. A single-phase rollback would have
     restored the first two before ever reading this one. */
  const folder = join(root, 'routers');
  const backup = readdirSync(folder).find((n) => n.startsWith('api.js.bak-recscope-'));
  ok('the backup to damage is there', Boolean(backup));
  writeFileSync(join(folder, backup), 'not the bytes this patcher replaced\n');
  const r = run(['--root', root, '--rollback']);
  ok('the rollback refuses', r.status !== 0);
  ok('TenantAuthMiddleware.js still carries the marker, so nothing was restored',
     readFileSync(join(root, 'middlewares/TenantAuthMiddleware.js'), 'utf8').includes(MARKER));
  ok('CallListRepository.js still carries it too',
     readFileSync(join(root, 'repositories/CallListRepository.js'), 'utf8').includes(MARKER));
  ok('the installed modules are still there',
     INSTALLED.every((rel) => existsSync(join(root, rel))));
  ok('the manifest is still there', existsSync(join(root, MANIFEST)));
  /* The damaged backup is the only difference from the patched tree. */
  writeFileSync(join(folder, backup), readFileSync(join(DIST_1429, 'routers/api.js')));
  is('nothing else moved', treeprint(root), patched);
  /* THE CONTROL: with the backup put back, the same rollback succeeds. */
  is('the control: the undamaged rollback exits 0',
     run(['--root', root, '--rollback']).status, 0);
}

console.log('11. a tree that is not a tenant-api dist is refused with exit 3');
{
  const root = join(TMP, 'not-a-dist');
  mkdirSync(join(root, 'routers'), { recursive: true });
  writeFileSync(join(root, 'routers/somethingElse.js'), 'module.exports = {};\n');
  const before = treeprint(root);
  const r = run(['--root', root, '--apply']);
  is('a foreign tree is refused, exit 3', r.status, 3);
  is('and it wrote nothing', treeprint(root), before);
  is('a rollback with no manifest refuses too',
     run(['--root', root, '--rollback']).status, 3);
}

console.log(`\nc2-recordings-scope tenant lifecycle: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
