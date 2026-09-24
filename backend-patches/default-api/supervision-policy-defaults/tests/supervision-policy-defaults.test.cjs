/* Drives the REAL patched services/settingsResolver.js (patched by the real
 * patcher, applied to a fresh copy of the pristine live-181 bytes) directly -
 * no server, no Express, exactly how CompanyApplyScopeController and the
 * "which level decided" chooser call resolveSetting() today.
 *
 * Also runs the UNPATCHED pristine file as the CONTROL: it must answer
 * value:null/source:"default" for an unstored CA-B6 field - the exact gap
 * audit item (e) found - before the patch fills it.
 *
 * Run: node supervision-policy-defaults.test.cjs
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PATCHER = path.join(ROOT, 'patch_supervision_policy_defaults.py');
const PRISTINE = path.join(ROOT, 'tests/fixtures/pristine/services/settingsResolver.js');

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) pass += 1;
  else failures.push(`${name}${detail ? `  ${detail}` : ''}`);
};
const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');

const buildTree = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'supervision-defaults-'));
  fs.mkdirSync(path.join(dir, 'services'), { recursive: true });
  fs.copyFileSync(PRISTINE, path.join(dir, 'services/settingsResolver.js'));
  return dir;
};

/* ---- 1 · CONTROL: the pristine resolver answers null/"default" for an
   unstored CA-B6 field - the gap audit item (e) found. --------------------- */
{
  delete require.cache[require.resolve(PRISTINE)];
  const { resolveSetting } = require(PRISTINE);
  const r = resolveSetting({ key: 'barge_announce', company: null });
  ok('CONTROL: pristine resolver answers null for an unstored CA-B6 field',
    r.value === null && r.source === 'default', JSON.stringify(r));
}

const dir = buildTree();
const apply = spawnSync('python3', [PATCHER, dir, '--apply'], { encoding: 'utf8' });
ok('patcher --apply exits 0', apply.status === 0, apply.stdout + apply.stderr);

const patchedPath = path.join(dir, 'services/settingsResolver.js');
delete require.cache[require.resolve(patchedPath)];
const { resolveSetting } = require(patchedPath);

/* ---- 2 · every one of the five fills its own default --------------------- */
const DEFAULTS = {
  barge_announce: 'announce',
  recording_direction: 'both',
  recording_pause_allowed: true,
  recording_on_conference: 'continue',
  external_transfer_scope: 'company',
};
Object.entries(DEFAULTS).forEach(([field, expected]) => {
  const r = resolveSetting({ key: field, company: null, office: null, person: null });
  ok(`2: ${field} resolves to its safe default when nothing is stored`,
    r.value === expected && r.source === 'default' && r.editable === true, JSON.stringify(r));
});

/* ---- 3 · a stored value still wins - the fill only fires on emptiness ---- */
{
  const r = resolveSetting({ key: 'barge_announce', company: { barge_announce: { apply: true, value: 'silent' } } });
  ok('3a: a company value overrides the default', r.value.value === 'silent' && r.source === 'company', JSON.stringify(r));
  const r2 = resolveSetting({ key: 'barge_announce', company: { barge_announce: { apply: false, locked: true } }, person: { barge_announce: 'silent' } });
  ok('3b: a person value under a VALUELESS company lock still wins and stays frozen (lock semantics unchanged)',
    r2.value === 'silent' && r2.source === 'person' && r2.locked === true && r2.editable === false, JSON.stringify(r2));
}

/* ---- 4 · recording is untouched - no behaviour change (CA-Q24) ---------- */
{
  const r = resolveSetting({ key: 'recording', company: null });
  ok('4: recording still answers null/"default" - not filled', r.value === null && r.source === 'default', JSON.stringify(r));
}

/* ---- 5 · a pre-existing governed field's lock/required semantics unchanged
   (transcription: inSettings("transcription") - settings path equals the
   feature key, unlike "voicemail" which maps to "voicemail_pin"). --------- */
{
  const r = resolveSetting({ key: 'transcription', company: { transcription: { apply: true, locked: true, x: 1 } } });
  ok('5: transcription (pre-existing field) still locks and applies exactly as before',
    r.locked === true && r.source === 'company' && r.value.x === 1, JSON.stringify(r));
}

/* ---- 6 · idempotent re-apply --------------------------------------------- */
const reapply = spawnSync('python3', [PATCHER, dir, '--apply'], { encoding: 'utf8' });
ok('6a: second --apply exits 0', reapply.status === 0, reapply.stdout + reapply.stderr);
ok('6b: prints ALREADY APPLIED', /ALREADY APPLIED/.test(reapply.stdout), reapply.stdout);

/* ---- 7 · rollback restores byte-identical, removes the installed file --- */
const rb = spawnSync('python3', [PATCHER, dir, '--rollback', '--apply'], { encoding: 'utf8' });
ok('7a: rollback exits 0', rb.status === 0, rb.stdout + rb.stderr);
const restored = fs.readFileSync(patchedPath);
const pristine = fs.readFileSync(PRISTINE);
ok('7b: rollback is byte-identical to the pristine file', md5(restored) === md5(pristine), `${md5(restored)} vs ${md5(pristine)}`);
ok('7c: rollback removed the installed registry', !fs.existsSync(path.join(dir, 'services/supervisionPolicyDefaults.js')));

fs.rmSync(dir, { recursive: true, force: true });

console.log('');
console.log('================================================================');
console.log(`checks: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('FAIL ' + f));
  process.exit(1);
}
console.log('ALL PASS');
process.exit(0);
