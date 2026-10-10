/* docs/deploy-order.json and RC2 section 3 must be the same ORDER, both ways.
 *
 * WHY. d6-menu-delete-keeps-routing was named in RC2 section 3 Step 5 all
 * along. It had no row in DEPLOY-CHAINS and no hop in the proof script, and
 * nothing anywhere compared the list of packages the release says to deploy
 * with the list the proof drives. So the proof was green while d6's two live
 * controllers were unmodelled, and the deployer applied it on 181 to bytes no
 * ladder had ever produced. This is the comparison that was missing.
 *
 * FORWARD  every package in deploy-order.json names an RC2 step that exists,
 *          and the string it says RC2 calls it by is in that step's text.
 * BACK     every patcher filename RC2 section 3 quotes, and every
 *          backend-patches package directory it quotes, is either an entry in
 *          deploy-order.json or declared in `_rc2_tokens_not_packages` with a
 *          reason. A token that is neither FAILS.
 *
 * The back direction is a floor, not a ceiling: RC2 also names packages in
 * prose ("the C6 governed-writer patchers"), and prose cannot be matched
 * safely. The forward direction and scripts/check-deploy-order-complete.cjs
 * are what cover those.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const ORDER = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/deploy-order.json'), 'utf8'));
const RC2 = fs.readFileSync(path.join(ROOT, 'docs/RELEASE-CANDIDATE-RC2-2026-09-21.md'), 'utf8');

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
};

/* ---- section 3, split by step ------------------------------------------ */

const from = RC2.indexOf('## 3. THE CONSOLIDATED DEPLOY ORDER');
const to = RC2.indexOf('## 3b.');
ok('RC2 section 3 is where this test expects it', from > 0 && to > from);
const section3 = RC2.slice(from, to);
/* THE CONTROL for that slice: a string known to be inside it, and one known to
   be outside it. A slice that came back empty would pass every check below. */
ok('  the control: a heading known to be inside section 3 is inside it',
  section3.includes('### Step 5 — recordings, people, and the delete-integrity set'));
ok('  the control: a heading known to be OUTSIDE it is not in the slice',
  !section3.includes('## 4. ENFORCEMENT SWITCHES'));

const steps = new Map();
{
  const parts = section3.split(/^### (Step [0-9]+)/m);
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i];
    steps.set(name, (steps.get(name) || '') + parts[i + 1]);
  }
}
ok('section 3 splits into the steps this file names', steps.size >= 10, `${steps.size} steps`);

/* ---- FORWARD ----------------------------------------------------------- */

for (const pkg of ORDER.packages) {
  const body = steps.get(pkg.rc2_step);
  ok(`${pkg.package}: RC2 has the step it claims (${pkg.rc2_step})`, Boolean(body));
  if (!body) continue;
  ok(`${pkg.package}: RC2 ${pkg.rc2_step} names it as "${pkg.rc2_names}"`,
    body.includes(pkg.rc2_names));
  if (pkg.patcher) {
    ok(`${pkg.package}: its patcher is on disk where the ORDER says`,
      fs.existsSync(path.join(ROOT, pkg.patcher)), pkg.patcher);
  }
  ok(`${pkg.package}: it is either exercised or says why not`,
    Boolean(pkg.exercised_as || pkg.exercised_in_log || pkg.not_exercised_why));
}

ok('the declared not-exercised count matches the entries',
  ORDER._not_exercised_count === ORDER.packages.filter((p) => p.not_exercised_why).length,
  `${ORDER._not_exercised_count} declared, `
  + `${ORDER.packages.filter((p) => p.not_exercised_why).length} present`);

/* ---- BACK -------------------------------------------------------------- */

const known = new Set();
for (const pkg of ORDER.packages) {
  known.add(pkg.package);
  /* `audit-outcome/columns` accounts for the token `audit-outcome`, and
     `c1-guard-dist/e01-...` for `c1-guard-dist`: a package name here is
     <directory>/<rung>, and the directory is what RC2 quotes. */
  known.add(pkg.package.split('/')[0]);
  known.add(pkg.rc2_names);
  if (pkg.patcher) known.add(path.basename(pkg.patcher));
}
const excused = ORDER._rc2_tokens_not_packages || {};

/* every directory name under backend-patches, to two levels */
const dirs = new Set();
const walk = (dir, depth) => {
  if (depth > 2) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    dirs.add(entry.name);
    walk(path.join(dir, entry.name), depth + 1);
  }
};
walk(path.join(ROOT, 'backend-patches'), 0);

const quoted = new Set();
for (const match of section3.match(/`[^`\n]+`/g) || []) {
  const raw = match.slice(1, -1);
  if (/\.(py|sh|cjs)$/.test(raw)) quoted.add(path.basename(raw));
  const bare = raw.replace(/^switch\//, '');
  if (dirs.has(bare)) quoted.add(bare);
}
ok('  the control: section 3 quotes tokens this test can see', quoted.size > 10,
  `${quoted.size} tokens`);

const unaccounted = [...quoted].filter((token) => !known.has(token) && !(token in excused));
ok('every package RC2 section 3 quotes is in the ORDER, or excused in writing',
  unaccounted.length === 0, unaccounted.join(', '));

for (const [token, why] of Object.entries(excused)) {
  ok(`  the excuse for \`${token}\` is a sentence, not a shrug`,
    String(why).trim().length >= 40);
  ok(`  \`${token}\` is still quoted in section 3, so the excuse is not dead`,
    quoted.has(token));
}

/* ---- THE CONTROL: a planted package RC2 does not name ------------------ */

{
  const planted = { ...ORDER.packages[0], package: 'zz-not-a-real-package', rc2_names: 'zz-not-a-real-package' };
  const body = steps.get(planted.rc2_step) || '';
  ok('THE CONTROL: a package RC2 does not name is NOT found in its step',
    !body.includes(planted.rc2_names));
}
{
  /* and the other direction: a token nobody declares must come out as
     unaccounted, or the BACK check is a dead branch. */
  const fake = 'patch_zz_not_a_real_patcher.py';
  const wouldFail = !known.has(fake) && !(fake in excused);
  ok('THE CONTROL: an undeclared token would be reported unaccounted', wouldFail);
}

console.log(`deploy-order vs RC2 section 3: ${passed} passed, ${failed} failed`);
assert.strictEqual(failed, 0);
