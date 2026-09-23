'use strict';
// S0-6, half one: does backend-patches/patch-guard.sh actually refuse?
// Synthetic callers only - no real patch script is executed, and nothing here
// reaches a host.
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const guard = path.join(root, 'backend-patches', 'patch-guard.sh');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'patch-guard-'));
fs.copyFileSync(guard, path.join(scratch, 'patch-guard.sh'));

const LOCATOR = '. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; '
  + 'until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; '
  + 'echo "$p/patch-guard.sh")"';

// A caller whose "body" only records that it ran, and with which arguments.
function caller(name, declaration) {
  const dir = path.join(scratch, 'nested');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    declaration,
    LOCATOR,
    'echo "BODY RAN"',
    'echo "ARGS:[${*:-}]"',
    'touch "$(dirname "$0")/../applied.marker"',
    '',
  ].join('\n'));
  return file;
}

function run(file, args) {
  const marker = path.join(scratch, 'applied.marker');
  if (fs.existsSync(marker)) fs.unlinkSync(marker);
  const r = spawnSync('bash', [file, ...args], { encoding: 'utf8' });
  return {
    status: r.status,
    out: `${r.stdout}${r.stderr}`,
    ran: fs.existsSync(marker),
  };
}

const noDryRun = caller('apply-nodry.sh', "MCM_PATCH_DRY=''  # S0-6");
const ownCheck = caller('apply-check.sh', "MCM_PATCH_DRY='--check'  # S0-6");
const native = caller('apply-native.sh', "MCM_PATCH_DRY='native'  # S0-6");

// 1. No dry-run mode of its own, no flag: stops, says so, touches nothing.
let r = run(noDryRun, []);
assert.strictEqual(r.status, 0, 'a refusal is not an error');
assert.ok(/DRY RUN/.test(r.out), 'must announce the dry run');
assert.strictEqual(r.ran, false, 'the body must NOT have run');

// CONTROL for that zero: the same caller, same marker, with --apply.
r = run(noDryRun, ['--apply']);
assert.strictEqual(r.status, 0);
assert.strictEqual(r.ran, true, 'control failed: --apply must run the body');
assert.ok(/ARGS:\[\]/.test(r.out), '--apply is the guard\'s flag and must be stripped');

// 2. A script with its own --check: no flag means the guard supplies --check.
r = run(ownCheck, []);
assert.strictEqual(r.ran, true, 'this one runs its own check path');
assert.ok(/ARGS:\[--check\]/.test(r.out), 'the guard must prepend --check');
assert.ok(/DRY RUN \(--check\)/.test(r.out));

// ... and the positional argument survives in front of nothing else.
r = run(ownCheck, ['/some/tree']);
assert.ok(/ARGS:\[--check \/some\/tree\]/.test(r.out), 'positionals keep their order');

// ... and --apply removes the injected flag entirely.
r = run(ownCheck, ['--apply', '/some/tree']);
assert.ok(/ARGS:\[\/some\/tree\]/.test(r.out), 'apply must not carry --check');
assert.ok(!/DRY RUN/.test(r.out));

// ... and an explicitly typed --check is not doubled.
r = run(ownCheck, ['--check', '/some/tree']);
assert.ok(/ARGS:\[--check \/some\/tree\]/.test(r.out), '--check must not be doubled');

// 3. A script that already gates itself on --apply: arguments pass through
// untouched, because the script's own parser is the gate.
r = run(native, []);
assert.ok(/ARGS:\[\]/.test(r.out));
r = run(native, ['--apply']);
assert.ok(/ARGS:\[--apply\]/.test(r.out), 'native scripts must still see --apply');

// 4. Sourcing without declaring the mode is a hard stop, not a silent apply.
const undeclared = path.join(scratch, 'nested', 'apply-undeclared.sh');
fs.writeFileSync(undeclared, ['#!/usr/bin/env bash', 'set -euo pipefail', LOCATOR, 'echo "BODY RAN"', ''].join('\n'));
r = run(undeclared, ['--apply']);
assert.strictEqual(r.status, 2, 'an undeclared script must refuse, exit 2');
assert.ok(!/BODY RAN/.test(r.out));

/* 5. Every BUNDLED copy is byte-identical to the shared one.
 *
 * A package a README tells you to copy alone to a host cannot reach
 * backend-patches/patch-guard.sh by walking up from BASH_SOURCE, so it has to
 * carry its own. Two copies of a guard are two guards, and the one that drifts
 * is the one nobody reads. `audit-outcome/apply-audit-outcome-columns.sh` is
 * the case that already bit: piped over ssh it has no BASH_SOURCE at all.
 */
const crypto = require('crypto');
const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
const bp = path.join(root, 'backend-patches');
const bundled = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'patch-guard.sh' && p !== guard) bundled.push(p);
  }
})(bp);
const sharedMd5 = md5(guard);
let guardChecks = 0;
for (const copy of bundled) {
  assert.strictEqual(md5(copy), sharedMd5,
    `${path.relative(root, copy)} is not byte-identical to backend-patches/patch-guard.sh`);
  guardChecks += 1;
}
console.log(`  bundled patch-guard.sh copies checked: ${guardChecks} (shared md5 ${sharedMd5})`);
/* THE CONTROL. A zero here would otherwise mean either "they all match" or
   "the walker found nothing", and those are not the same answer. */
assert.ok(bundled.length > 0, 'the walker found no bundled copy at all - it cannot fail');
const planted = path.join(scratch, 'planted-patch-guard.sh');
fs.writeFileSync(planted, fs.readFileSync(guard, 'utf8') + '\n# drifted\n');
assert.notStrictEqual(md5(planted), sharedMd5, 'the control: a drifted copy must be seen');

fs.rmSync(scratch, { recursive: true, force: true });
console.log('patch-guard: 11 assertions passed (refusal and its control), plus the bundled-copy sweep.');
