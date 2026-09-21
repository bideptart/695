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

fs.rmSync(scratch, { recursive: true, force: true });
console.log('patch-guard: 11 assertions passed (refusal and its control).');
