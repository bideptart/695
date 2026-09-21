/* The chain proof must refuse rather than work at the filesystem root.
 *
 * Audit D-A9: `WORK="${1:-$(mktemp -d -t prove-chains-XXXXXX)}"` was unchecked.
 * `set -u` does not help — a command substitution that FAILS yields an empty
 * string, not an unset variable — so with a bad TMPDIR the script ran
 * `rm -rf ""` and `mkdir -p "" /logs /tree /original /module-load`, unpacked
 * 733 live-byte files into `/tree` on the build host, and still reported 202
 * checks passed. It is run as root on deploy day.
 *
 * This drives that exact condition with a PATH-shadowed `mktemp` that fails,
 * and requires a non-zero exit and nothing created outside a sandbox.
 *
 * ITS CONTROL is the last case: a work directory that IS valid must get PAST
 * the guard. Without it, a script that refused everything would pass this.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'prove-deploy-chains.sh');

let passed = 0;
let failed = 0;
const ok = (label, fn) => {
  try { fn(); passed += 1; console.log(`  ok   ${label}`); } catch (error) { failed += 1; console.error(`  FAIL ${label}: ${error.message}`); }
};

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-sandbox-'));
const fakebin = path.join(scratch, 'bin');
fs.mkdirSync(fakebin);
/* A mktemp that always fails, the way it does when TMPDIR does not exist. */
fs.writeFileSync(path.join(fakebin, 'mktemp'), '#!/bin/sh\necho "mktemp: failed to create directory via template" >&2\nexit 1\n');
fs.chmodSync(path.join(fakebin, 'mktemp'), 0o755);

const run = (args, env = {}) => spawnSync('bash', [SCRIPT, ...args], {
  encoding: 'utf8',
  cwd: scratch,
  env: { ...process.env, ...env },
  timeout: 120000,
});

const rootBefore = new Set(fs.readdirSync('/'));

try {
  /* ---- 1. the reproduction: mktemp fails, no argument given ------------- */
  const failed_mktemp = run([], { PATH: `${fakebin}:${process.env.PATH}` });
  ok('a failing mktemp makes the script exit non-zero', () => {
    assert.notStrictEqual(failed_mktemp.status, 0, `exited ${failed_mktemp.status}`);
  });
  ok('and it says REFUSED, naming what to do instead', () => {
    const out = `${failed_mktemp.stdout}${failed_mktemp.stderr}`;
    assert.match(out, /REFUSED/);
    assert.match(out, /explicit work directory/);
  });
  ok('and it created nothing at the filesystem root', () => {
    const now = fs.readdirSync('/').filter((name) => !rootBefore.has(name));
    assert.deepStrictEqual(now, [], `new entries at /: ${now.join(', ')}`);
  });
  ok('and it created nothing in the directory it was run from', () => {
    const left = fs.readdirSync(scratch).filter((n) => n !== 'bin');
    assert.deepStrictEqual(left, [], `left behind: ${left.join(', ')}`);
  });

  /* ---- 2. the other ways WORK can be wrong ----------------------------- */
  ok('an explicit "/" is refused', () => {
    const r = run(['/']);
    assert.notStrictEqual(r.status, 0);
    assert.match(`${r.stdout}${r.stderr}`, /REFUSED/);
  });
  ok('a work directory that does not exist is refused, not created', () => {
    const missing = path.join(scratch, 'not-there');
    const r = run([missing]);
    assert.notStrictEqual(r.status, 0);
    assert.match(`${r.stdout}${r.stderr}`, /does not exist/);
    assert.ok(!fs.existsSync(missing), 'it created the directory it was told to refuse');
  });
  ok('a work directory inside the repository is refused', () => {
    const inside = path.join(ROOT, 'node_modules', '.tmp');
    fs.mkdirSync(inside, { recursive: true });
    const r = run([inside]);
    assert.notStrictEqual(r.status, 0);
    assert.match(`${r.stdout}${r.stderr}`, /inside the repository/);
  });

  /* ---- 3. THE CONTROL: a valid directory gets past the guard ------------ */
  ok('CONTROL: a valid work directory is accepted, and the run stops later, elsewhere', () => {
    const good = path.join(scratch, 'good');
    fs.mkdirSync(good);
    /* MCM_LIVE points at nothing, so the run refuses at the NEXT check —
       which is the proof that the WORK guard let it through. */
    const r = run([good], { MCM_LIVE: path.join(scratch, 'no-such-live-read', 'var') });
    const out = `${r.stdout}${r.stderr}`;
    assert.doesNotMatch(out, /explicit work directory/, 'the WORK guard refused a directory that is fine');
    assert.match(out, /no dated live copy|live-bytes-181/, `stopped somewhere unexpected: ${out.slice(0, 400)}`);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(`chain script sandbox: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
