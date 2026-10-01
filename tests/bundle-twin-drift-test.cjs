/* A source bundle must not lag its src/ twin.
 *
 * Backend work is delivered twice: as a `git bundle` + `.patch` exported from a
 * backend worktree, and as a source twin under the package's own `src/`. The
 * twin is what a reviewer reads and what later lanes edit; the bundle is what
 * the owner's developer actually applies. When a lane edits the twin and does
 * not re-export the bundle, the two disagree and the bundle silently ships the
 * older behaviour. Two packages were in exactly that state on 21 Sep 2026.
 *
 * WHAT THIS CHECKS. For every package that ships BOTH a `.patch` and a `src/`
 * twin: every line the patch ADDS to a file that also exists in the twin must
 * still be present in the twin. A line the patch adds that the twin no longer
 * has means the twin moved on and the export did not.
 *
 * WHAT IT CANNOT CHECK. It does not open the bundle -- that needs the backend
 * repository, which is not reachable from a test in this repo. A bundle whose
 * .patch agrees with the twin can still have been exported from a different
 * commit. The `.patch` is the proxy, and this says so rather than implying more.
 *
 * ITS CONTROL: a synthetic patch that adds a line no twin contains must fail.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BP = path.join(ROOT, 'backend-patches');

let passed = 0;
let failed = 0;
const ok = (name, cond) => { if (cond) passed += 1; else { failed += 1; console.error('FAIL ' + name); } };

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

const files = walk(BP);
const patches = files.filter((f) => f.endsWith('.patch'));

/* The added lines of a patch, by the path the patch writes them to. */
const addedByPath = (text) => {
  const byPath = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const m = /^\+\+\+ b\/(.+?)\s*$/.exec(line);
    if (m) { current = m[1]; if (!byPath.has(current)) byPath.set(current, []); continue; }
    if (!current) continue;
    if (line.startsWith('+++') || !line.startsWith('+')) continue;
    const body = line.slice(1).trim();
    /* Short or punctuation-only lines match anything; they prove nothing. */
    if (body.length < 25) continue;
    byPath.get(current).push(body);
  }
  return byPath;
};

/* The twin copy of a path the patch names, if this package ships one.
 *
 * RC2 phase 4. Where a package ships BOTH `X.ts` and `X.fixed.ts`, the `.ts` is
 * the PRE-FIX copy - the patcher's input, kept so a test can drive the attack
 * and watch it succeed - and the `.fixed.ts` is the twin. crm-integration-api
 * says so in its own test (`FIXED_DEFAULT` / `PREFIX_DEFAULT`). Comparing a
 * patch's added lines against the pre-fix copy asks whether the fix is in the
 * file the fix was written to change, so it can only ever report drift. Both of
 * that package's KNOWN_DRIFT lines were that, and neither was real. */
const twinFor = (patchFile, repoPath) => {
  let dir = path.dirname(patchFile);
  for (let i = 0; i < 4; i += 1) {
    for (const base of ['src', 'src-twin', 'source']) {
      // src/controllers/X.ts in the backend repo -> <pkg>/src/controllers/X.ts here
      const stripped = repoPath.replace(/^src\//, '');
      const candidate = path.join(dir, base, stripped);
      const fixed = candidate.replace(/\.([tj]s)$/, '.fixed.$1');
      if (fs.existsSync(fixed)) return fixed;
      if (fs.existsSync(candidate)) return candidate;
    }
    dir = path.dirname(dir);
    if (!dir.startsWith(BP)) break;
  }
  return null;
};

/* KNOWN DRIFT. Eleven pairs were measured on 21 September 2026 while assembling
 * RC2 and carried here as an explicit list rather than as silence. RC2 phase 4
 * closed all eleven, so the list is EMPTY and every pair is now checked for
 * real. How each one was closed:
 *
 *   nine pairs across five default-api packages (audit-outcome, c14, c5, c7,
 *   d7) - re-exported from a worktree of /home/ucaas/UCAAS/mcm-repos/default-api
 *   on host 215, with the twin's CURRENT content committed on top of the lane
 *   branch. Each `.patch` is now ONE squashed change against the prerequisite
 *   rather than a format-patch of the whole range: re-emitting every
 *   intermediate commit re-emits lines a later commit replaced, which is the
 *   drift itself.
 *
 *   two pairs in crm-integration-api - NOT real drift. That package ships the
 *   PRE-FIX copy as `CRMRepository.ts` and the twin as `CRMRepository.fixed.ts`,
 *   and `twinFor` was comparing the fix against the file the fix changes. The
 *   mapping is fixed above. Its hand-written `.settings-owner-scope.patch` was
 *   separately regenerated from the two twins, because its wording HAD fallen
 *   behind.
 *
 * The list stays here, empty, with this note: a pair that is fixed must be
 * deleted from it, and this test fails until it is, so it cannot outlive the
 * problem. Anything drifting now fails immediately. */
const KNOWN_DRIFT = new Set([]);
const seenKnown = new Set();

const drifted = [];
let compared = 0;

for (const patchFile of patches) {
  const text = fs.readFileSync(patchFile, 'utf8');
  for (const [repoPath, adds] of addedByPath(text)) {
    if (!adds.length) continue;
    const twin = twinFor(patchFile, repoPath);
    if (!twin) continue;
    compared += 1;
    const twinText = fs.readFileSync(twin, 'utf8');
    const missing = adds.filter((line) => !twinText.includes(line));
    const key = path.relative(ROOT, patchFile) + '::' + path.relative(ROOT, twin);
    if (missing.length) {
      if (KNOWN_DRIFT.has(key)) { seenKnown.add(key); continue; }
      drifted.push({
        patch: path.relative(ROOT, patchFile),
        twin: path.relative(ROOT, twin),
        missing: missing.length,
        of: adds.length,
        first: missing[0].slice(0, 90),
      });
    }
  }
}

console.log('bundle/twin pairs compared: ' + compared);
for (const d of drifted) {
  console.error('DRIFT  ' + d.patch);
  console.error('       twin ' + d.twin);
  console.error('       ' + d.missing + ' of ' + d.of + ' added lines are no longer in the twin');
  console.error('       first: ' + d.first);
}

ok('there is something to compare (the walker found patches and twins)', compared > 0);
ok('no NEW shipped .patch lags its src/ twin', drifted.length === 0);

/* The exception list expires by itself: a pair that has been re-exported stops
   drifting, stops being seen here, and this fails until the line is deleted. */
for (const key of KNOWN_DRIFT) {
  ok('KNOWN_DRIFT is still real, delete this line once it is fixed: ' + key, seenKnown.has(key));
}
console.log('known drift still open: ' + seenKnown.size + ' of ' + KNOWN_DRIFT.size);

/* RC2 phase 4. EVERY shipped bundle must record a COMPLETE history.
 *
 * Ten of the sixteen were incremental against prerequisite commits that exist
 * only in /home/ucaas/UCAAS/mcm-repos on host 215, so if 215 were lost those
 * ten could not be applied anywhere. `git bundle verify` run from an EMPTY
 * repository is the honest test: a repository that already holds the
 * prerequisite would pass either way. All sixteen are now complete and under
 * the ~50 MB ceiling; a bundle over it would legitimately stay incremental,
 * name its prerequisite in its README, and be listed here instead. */
{
  const { execFileSync } = require('child_process');
  const os = require('os');
  const bundles = files.filter((f) => f.endsWith('.bundle'));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-bundle-verify-'));
  const empty = path.join(scratch, 'empty');
  fs.mkdirSync(empty);
  const git = (cwd, args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git(empty, ['init', '-q']);
  const complete = (bundle) => {
    try { return /complete history/.test(git(empty, ['bundle', 'verify', bundle])); }
    catch { return false; }
  };
  const incomplete = bundles.filter((b) => !complete(b));
  for (const b of incomplete) console.error('INCREMENTAL  ' + path.relative(ROOT, b));
  ok('there are bundles to check', bundles.length > 0);
  ok('every shipped bundle records a complete history, from an EMPTY repo',
     incomplete.length === 0);

  /* THE CONTROL. The same check, on a bundle built to be incremental on
     purpose. Without it a green row would only mean `git bundle verify` never
     says no. */
  const src = path.join(scratch, 'src');
  fs.mkdirSync(src);
  git(src, ['init', '-q']);
  git(src, ['config', 'user.email', 'control@example.invalid']);
  git(src, ['config', 'user.name', 'control']);
  fs.writeFileSync(path.join(src, 'a.txt'), 'one\n');
  git(src, ['add', 'a.txt']);
  git(src, ['commit', '-q', '-m', 'one']);
  fs.writeFileSync(path.join(src, 'a.txt'), 'two\n');
  git(src, ['add', 'a.txt']);
  git(src, ['commit', '-q', '-m', 'two']);
  const partial = path.join(scratch, 'partial.bundle');
  git(src, ['bundle', 'create', partial, 'HEAD~1..HEAD', '--branches']);
  const whole = path.join(scratch, 'whole.bundle');
  git(src, ['bundle', 'create', whole, '--all']);
  ok('the control: an INCREMENTAL bundle is reported as not complete', !complete(partial));
  ok('the control: a complete bundle of the same repo IS reported complete', complete(whole));
  fs.rmSync(scratch, { recursive: true, force: true });
}

/* THE CONTROL. The check has to be able to fail, or a zero means nothing. */
{
  const synthetic = [
    '--- a/src/controllers/Nothing.ts',
    '+++ b/src/controllers/Nothing.ts',
    '+const thisLineIsNotInAnyTwinAnywhereInThisRepository = true;',
  ].join('\n');
  const adds = addedByPath(synthetic).get('src/controllers/Nothing.ts');
  ok('the control: a long added line is collected', adds.length === 1);
  const anyTwin = files.find((f) => /\/(src|src-twin|source)\//.test(f) && /\.(ts|js)$/.test(f));
  ok('the control: a twin exists to test against', !!anyTwin);
  if (anyTwin) {
    const twinText = fs.readFileSync(anyTwin, 'utf8');
    ok('the control: the planted line is reported missing', !twinText.includes(adds[0]));
  }
}

console.log('bundle-twin-drift: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
