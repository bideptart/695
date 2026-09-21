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

/* The twin copy of a path the patch names, if this package ships one. */
const twinFor = (patchFile, repoPath) => {
  let dir = path.dirname(patchFile);
  for (let i = 0; i < 4; i += 1) {
    for (const base of ['src', 'src-twin', 'source']) {
      // src/controllers/X.ts in the backend repo -> <pkg>/src/controllers/X.ts here
      const stripped = repoPath.replace(/^src\//, '');
      const candidate = path.join(dir, base, stripped);
      if (fs.existsSync(candidate)) return candidate;
    }
    dir = path.dirname(dir);
    if (!dir.startsWith(BP)) break;
  }
  return null;
};

/* KNOWN DRIFT, measured 21 September 2026 while assembling RC2, and carried as
 * an explicit list rather than as silence. Every one of these is a lane's
 * export that has fallen behind the twin the lane itself kept editing; each
 * needs its OWNING lane to re-export the bundle from a backend worktree, which
 * this repository cannot do. A pair that is fixed must be deleted from this
 * list, and this test then fails until it is -- so the list cannot outlive the
 * problem. Anything NOT on this list fails immediately. */
const KNOWN_DRIFT = new Set([
  'backend-patches/crm-integration-api/s2-crm-owner-scope.patch::backend-patches/crm-integration-api/src/repositories/CRMRepository.ts',
  'backend-patches/crm-integration-api/src/repositories/CRMRepository.settings-owner-scope.patch::backend-patches/crm-integration-api/src/repositories/CRMRepository.ts',
  'backend-patches/default-api/audit-outcome/default-api-c9-followup.patch::backend-patches/default-api/audit-outcome/src/middlewares/AuditTrail.ts',
  'backend-patches/default-api/c14-reserved-role-names/default-api-c14.patch::backend-patches/default-api/c14-reserved-role-names/src/controllers/Roles/index.ts',
  'backend-patches/default-api/c14-reserved-role-names/default-api-c14.patch::backend-patches/default-api/c14-reserved-role-names/src/lib/reservedRoleNames.ts',
  'backend-patches/default-api/c5-settings-resolver/c5-settings-resolver.patch::backend-patches/default-api/c5-settings-resolver/src/services/settingsResolver.ts',
  'backend-patches/default-api/c7-delete-keeps-routing/default-api-c7.patch::backend-patches/default-api/c7-delete-keeps-routing/src/controllers/UserController.ts',
  'backend-patches/default-api/c7-delete-keeps-routing/default-api-c7.patch::backend-patches/default-api/c7-delete-keeps-routing/src/helpers/removalRouting.ts',
  'backend-patches/default-api/d7-queue-delete-cleanup/default-api-d7.patch::backend-patches/default-api/d7-queue-delete-cleanup/src/helpers/queueRemoval.ts',
  'backend-patches/default-api/d7-queue-delete-cleanup/default-api-d7.patch::backend-patches/default-api/d7-queue-delete-cleanup/src/helpers/removalRouting.ts',
  'backend-patches/default-api/d7-queue-delete-cleanup/default-api-d7.patch::backend-patches/default-api/d7-queue-delete-cleanup/src/services/QueueReferenceCleanup.ts',
]);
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
