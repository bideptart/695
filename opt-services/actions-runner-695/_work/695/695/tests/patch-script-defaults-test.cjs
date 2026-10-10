'use strict';
// S0-6, half two: parse every backend-patches apply*.sh and fail if applying is
// the default. Nothing is executed - this reads the scripts as text.
//
// The zero this test reports is only worth having with a control beside it, so
// two fixtures in tests/fixtures/patch-defaults/ are audited by the same code:
// one known-bad that must be flagged, one known-good that must pass.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const LOCATOR_MARK = 'patch-guard.sh")"';
const DECLARATION = /^MCM_PATCH_DRY=('--check'|''|'native')(\s|$)/;

// Anything on this list can change a machine. None of it may run before the guard.
const REACHES = /(^|[;&|(\s])(ssh|scp|rsync|sudo|pm2|systemctl|docker|mysql|mongo|redis-cli|curl|wget|git|python3?|node|npm|npx|install|mkdir|cp|mv|rm|ln|sed|tee|chmod|chown|touch)([\s;&|)]|$)/;

function scriptFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scriptFiles(full, out);
    else if (/^apply.*\.sh$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Returns [] when the script dry-runs by default, or a list of reasons why not.
function audit(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const reasons = [];
  const declaredAt = lines.findIndex((l) => l.startsWith('MCM_PATCH_DRY='));
  const guardedAt = lines.findIndex((l) => l.includes(LOCATOR_MARK) && !l.trimStart().startsWith('#'));

  if (guardedAt === -1) { reasons.push('does not source patch-guard.sh, so it applies with no flag'); return reasons; }
  if (declaredAt === -1) reasons.push('sources the guard without declaring MCM_PATCH_DRY');
  else {
    if (!DECLARATION.test(lines[declaredAt])) reasons.push(`MCM_PATCH_DRY is not one of '--check' / '' / 'native': ${lines[declaredAt]}`);
    if (declaredAt !== guardedAt - 1) reasons.push('MCM_PATCH_DRY must sit on the line directly above the guard');
  }
  for (let i = 0; i < guardedAt; i += 1) {
    const line = lines[i];
    const code = line.trimStart();
    if (code === '' || code.startsWith('#')) continue;
    if (code.startsWith('set ') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(code)) continue;
    if (REACHES.test(line)) reasons.push(`line ${i + 1} can change a machine before the guard runs: ${code.slice(0, 70)}`);
  }
  return reasons;
}

// --- the control, first. A zero below is only meaningful if this passes. ---
const fixtures = path.join(root, 'tests', 'fixtures', 'patch-defaults');
const bad = audit(path.join(fixtures, 'known-bad-applies-by-default.sh'));
assert.ok(bad.length > 0, 'CONTROL FAILED: the known-bad fixture was not flagged, so this audit proves nothing');
const good = audit(path.join(fixtures, 'known-good-guarded.sh'));
assert.deepStrictEqual(good, [], `CONTROL FAILED: the known-good fixture was flagged: ${good.join('; ')}`);

// --- now the real scripts ---
const files = scriptFiles(path.join(root, 'backend-patches'), []).sort();
assert.ok(files.length >= 62, `expected at least 62 apply scripts, found ${files.length}`);

const failures = [];
for (const file of files) {
  const reasons = audit(file);
  if (reasons.length) failures.push(`${path.relative(root, file)}\n    - ${reasons.join('\n    - ')}`);
}
assert.deepStrictEqual(failures, [], `these patch scripts still apply by default:\n  ${failures.join('\n  ')}`);

assert.ok(fs.existsSync(path.join(root, 'backend-patches', 'patch-guard.sh')), 'the shared guard is missing');

// A package copied alone to a host carries its own guard; every copy must equal the shared one.
const guardBytes = fs.readFileSync(path.join(root, 'backend-patches', 'patch-guard.sh'));
const copiesOf = (dir, out) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) copiesOf(full, out);
    else if (entry.name === 'patch-guard.sh' && dir !== path.join(root, 'backend-patches')) out.push(full);
  }
  return out;
};
const copies = copiesOf(path.join(root, 'backend-patches'), []);
assert.ok(copies.some((c) => c.includes('account-people-truth')), 'account-people-truth is shipped alone and must bundle the guard');
for (const copy of copies) assert.ok(fs.readFileSync(copy).equals(guardBytes), `${path.relative(root, copy)} has drifted from the shared guard`);

console.log(`patch-script defaults: ${files.length} apply scripts dry-run with no flag (control: the known-bad fixture was flagged).`);
