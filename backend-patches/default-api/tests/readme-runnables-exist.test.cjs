/* A README that says "run this" must be naming a file that is actually here.
 *
 * WHAT WENT WRONG, 22 September 2026, on deploy day. `c12-service-half`'s
 * README section 10 opened with `node scripts/c12-extension-collisions.js` and
 * `node scripts/c12-default-office-report.js`, "from this package", followed by
 * "the three migrations (from this package - it is the only one that carries
 * them)". None of the five existed as a file anywhere in the tree. They were
 * inside `c12-service-half.bundle` and `c12-service-half.patch` only, which is
 * not something a deployer can run. A search for the script names over the
 * whole repository returned 0; the SAME search inside the package's own .patch
 * returned 24, which is what made the zero believable rather than a broken
 * grep.
 *
 * WHAT THIS CHECKS. Every README under `backend-patches/` is read for
 * invocations - `node X`, `python3 X`, `bash X`, `sh X` - whose argument looks
 * like a repository path, and the named file must EXIST SOMEWHERE IN THE TREE:
 * beside the README, at the repository root, or by its own name anywhere under
 * `backend-patches/`. The claim being checked is the deployer's - "this file is
 * in the package" - not a claim about which directory it sits in, so the last
 * of the three is the honest bar and it is still exact: a name that is nowhere
 * fails.
 *
 * WHAT IT DELIBERATELY IGNORES, because these are not claims about this repo:
 *   - anything under an absolute host path (/var/www, /opt, /root, /etc, /tmp)
 *   - `/path/to/...`, which is prose for "wherever you put it"
 *   - anything under `dist/`, which is the SERVICE's build output on the host
 *   - a path with a shell or placeholder metacharacter in it (<dist>, $VAR, *)
 *   - `npm`, `pm2`, `systemctl`, `mysql` and the rest: not file paths
 *
 * THE CONTROL. Two of them, because a scanner that finds nothing passes this
 * file silently. One: a name that IS present must be found by the same scan
 * (`c12-service-half/install_c12.py`). Two: a name that is NOT present must be
 * reported by the same matcher, so the matcher is exact rather than generous.
 *
 * Exit 0 passed, 1 failed.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PATCHES = path.join(ROOT, 'backend-patches');

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `:\n    ${detail}` : ''}`);
  }
};

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};

/* `node scripts/x.js`, `python3 a/b.py --flag`, `bash ./c.sh`. The runner has
 * to be at a word boundary so that `... | node x.js` and a bare mention of the
 * word "node" in prose read differently. */
const INVOCATION = /(?:^|[\s`(|;&])(node|python3|python|bash|sh)\s+(\.?\/?[\w./@+-]+\.(?:js|cjs|mjs|py|sh))/g;

const HOST_PATH = /^\/(?:var|opt|root|etc|tmp|home|usr)\b/;
const PLACEHOLDER = /[<>$*{}]/;
const SERVICE_TREE = /^\.?\/?dist\//;
const PROSE_PATH = /(?:^|\/)path\/to\//;

const everything = walk(PATCHES);
const readmes = everything.filter((f) => path.basename(f).toLowerCase().endsWith('.md'));
const byBasename = new Map();
for (const file of everything) {
  const key = path.basename(file);
  if (!byBasename.has(key)) byBasename.set(key, []);
  byBasename.get(key).push(file);
}

const claims = [];
for (const readme of readmes) {
  const text = fs.readFileSync(readme, 'utf8');
  for (const match of text.matchAll(INVOCATION)) {
    const target = match[2];
    if (HOST_PATH.test(target) || PLACEHOLDER.test(target)) continue;
    if (SERVICE_TREE.test(target) || PROSE_PATH.test(target)) continue;
    claims.push({ readme, runner: match[1], target });
  }
}

const resolveClaim = (claim) => {
  const beside = path.resolve(path.dirname(claim.readme), claim.target);
  if (fs.existsSync(beside)) return beside;
  const fromRoot = path.resolve(ROOT, claim.target.replace(/^\.\//, ''));
  if (fs.existsSync(fromRoot)) return fromRoot;
  const named = byBasename.get(path.basename(claim.target));
  if (named && named.length) return named[0];
  return null;
};

console.log('readme runnables');

/* ---- THE CONTROLS ------------------------------------------------------- */

ok('the scan reaches the READMEs at all',
  readmes.length > 20 && claims.length > 5,
  `${readmes.length} markdown files, ${claims.length} invocations`);

ok('CONTROL: a runnable that IS here is found by the same scan',
  claims.some((c) => c.target.endsWith('install_c12.py') && resolveClaim(c)),
  'nothing matched install_c12.py, so a pass below would mean the scan missed everything');

{
  /* CONTROL: the same matcher, over a line naming a file that is not here. */
  const invented = [...'node scripts/c12-no-such-report.js'.matchAll(INVOCATION)];
  ok('CONTROL: the matcher catches an invented runnable',
    invented.length === 1 && invented[0][2] === 'scripts/c12-no-such-report.js');
  ok('  and that invented path does not resolve',
    resolveClaim({ readme: path.join(PATCHES, 'default-api/c12-service-half/README.md'),
      target: 'scripts/c12-no-such-report.js' }) === null);
}

/* ---- the claim ---------------------------------------------------------- */

/* OPEN, not fixed, and named rather than filtered out silently. The first run
 * of this checker found one other README naming a runnable that is nowhere in
 * the tree - not as a file, not inside any `.patch`, not under any name. It is
 * an older lane (admin-scope, 3 September) and outside RC2's deploy order, so
 * it is not fixed on deploy day; it is written down instead. The list is
 * asserted to be EXACTLY this long, so a second one fails the gate. */
const KNOWN_MISSING = [
  {
    readme: 'backend-patches/admin-scope/README.md',
    target: 'patch_admin_scope_dist.py',
    status: 'OPEN - the file is in no directory and no .patch in this repository. '
      + 'admin-scope README lines 228, 257 and 310 all name it. Whoever owns that lane '
      + 'has to produce it or correct the README; it is not in RC2 Stage 1.',
  },
];
const isKnown = (c) => KNOWN_MISSING.some(
  (k) => path.relative(ROOT, c.readme) === k.readme && c.target === k.target);

const missing = claims.filter((c) => !resolveClaim(c));
const unexpected = missing.filter((c) => !isKnown(c));
ok('every runnable a backend-patches README tells somebody to run is here',
  unexpected.length === 0,
  unexpected.map((c) => `${path.relative(ROOT, c.readme)} says \`${c.runner} ${c.target}\``).join('\n    '));
ok('the KNOWN_MISSING list is still exactly the one open row, and it is still missing',
  missing.length === KNOWN_MISSING.length && KNOWN_MISSING.every(
    (k) => missing.some((c) => path.relative(ROOT, c.readme) === k.readme && c.target === k.target)),
  `missing now: ${missing.map((c) => c.target).join(', ') || 'none'}. `
  + 'If one of these has been produced, delete its row rather than leaving a stale excuse.');

/* ---- and the five C12 ones by name, with their md5s and git -------------- */

const C12 = path.join(PATCHES, 'default-api/c12-service-half');
const manifest = path.join(C12, 'MANIFEST.md5');
ok('c12-service-half ships a MANIFEST.md5', fs.existsSync(manifest));
if (fs.existsSync(manifest)) {
  const crypto = require('crypto');
  const rows = fs.readFileSync(manifest, 'utf8').split('\n')
    .filter((line) => /^[0-9a-f]{32}\s/.test(line))
    .map((line) => { const [md5, rel] = line.trim().split(/\s+/); return { md5, rel }; });
  /* Seven since 22 September 2026: the two reports, their shared runtime, the
     package.json that marks the directory CommonJS, and the three migrations.
     A deployer who copies fewer than all seven gets a report that dies on
     `require` before it opens a connection. */
  ok('  and it lists all seven runnables', rows.length === 7, `${rows.length} rows`);
  for (const row of rows) {
    const file = path.join(C12, row.rel);
    ok(`  ${row.rel} is here`, fs.existsSync(file));
    if (!fs.existsSync(file)) continue;
    const real = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
    ok(`  ${row.rel} is the bytes the manifest names`, real === row.md5, `${real} vs ${row.md5}`);
  }
  /* A file on disk is not a file in the repository. The whole defect was that
     these five lived only inside a bundle, so "tracked" is the claim. */
  const { execFileSync } = require('child_process');
  let tracked = '';
  try {
    tracked = execFileSync('git', ['ls-files', '--', path.relative(ROOT, C12)],
      { cwd: ROOT, encoding: 'utf8' });
  } catch (error) { tracked = ''; }
  ok('  git ls-files answers at all', tracked.split('\n').filter(Boolean).length > 5);
  for (const row of rows) {
    const rel = path.relative(ROOT, path.join(C12, row.rel));
    ok(`  ${row.rel} is tracked by git, not only on disk`, tracked.includes(rel));
  }
}

console.log(`readme runnables: ${passed} passed, ${failed} failed`);
assert.strictEqual(failed, 0);
