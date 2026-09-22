/* A test must exercise the module its patcher installs, not a copy of it.
 *
 * Audit D-A2: the C6 queue-retention suite pinned C10's rules module at md5
 * `442e9d…` and loaded it from another branch, while the release SHIPS
 * `798775…` and `patch_default_api_retention_sweep.py` deploys the shipped one.
 * The gate proved a module nobody installs, and the module everybody installs
 * had no coverage in that suite. Both halves passed. Nothing said otherwise.
 *
 * WHAT THIS PROVES
 *
 * §1  Every module a patcher installs exists, and the path is DERIVED from the
 *     patcher (its own `*_SOURCE = os.path.join(HERE, …)`), never re-typed.
 * §2  Where two patchers install a module of the same name from different
 *     paths, the bytes are identical — two copies that drifted are two
 *     answers.
 * §3  Every md5 a test PINS resolves to a file in this tree, or is declared
 *     below with the reason it cannot. `442e9d…` was a pin that resolved to
 *     nothing here, because the only copy of it was on another branch: that
 *     is exactly the signature this catches.
 *
 * WHAT IT DOES NOT PROVE, said plainly: it cannot tell that a test LOADED the
 * right bytes, only that the bytes it pins are bytes this tree has. The other
 * half of that guarantee is tests/tests-are-self-contained-test.cjs, which
 * forbids reading anything outside this tree at run time. The two together are
 * the claim; neither alone is.
 *
 * §4 is the control: a pin of a file that does not exist must fail, and a pin
 * of a file that does must not.
 */

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BP = path.join(ROOT, 'backend-patches');

let passed = 0;
let failed = 0;
const ok = (label, fn) => {
  try { fn(); passed += 1; } catch (error) { failed += 1; console.error(`  FAIL ${label}: ${error.message}`); }
};

const md5 = (file) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');

/* ---- every md5 in the tree --------------------------------------------- */

const inTree = new Set();
const walk = (dir, fn) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      walk(full, fn);
    } else if (entry.isFile()) fn(full);
  }
};
walk(ROOT, (file) => { try { inTree.add(md5(file)); } catch { /* unreadable, not a pin */ } });

/* ---- §1 what the patchers install -------------------------------------- */

const installs = [];
walk(BP, (file) => {
  if (!file.endsWith('.py')) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(/^([A-Z0-9_]*SOURCE)\s*=\s*os\.path\.join\(\s*HERE\s*,\s*([^)]+)\)/gm)) {
    const parts = [...m[2].matchAll(/"([^"]+)"|'([^']+)'|\b([A-Z][A-Z0-9_]*)\b/g)]
      .map((p) => p[1] ?? p[2] ?? (new RegExp(`^${p[3]}\\s*=\\s*["']([^"']+)["']`, 'm').exec(text) || [])[1]);
    if (parts.some((p) => p === undefined)) continue;
    installs.push({ patcher: path.relative(ROOT, file), constant: m[1], source: path.resolve(path.dirname(file), ...parts) });
  }
});

ok('the patcher sweep found the installers it is meant to', () => {
  assert.ok(installs.length >= 15, `only ${installs.length} module installers found`);
  assert.ok(installs.some((i) => i.source.endsWith('c10-voicemail-levels/src/voicemailRetentionRules.js')),
    'the module D-A2 was filed against is not in the sweep');
});

for (const install of installs) {
  ok(`${install.patcher} installs a module that is in this tree (${install.constant})`, () => {
    assert.ok(fs.existsSync(install.source), `${path.relative(ROOT, install.source)} does not exist`);
  });
}

/* ---- §2 one module name, one set of bytes ------------------------------ */

const byName = new Map();
for (const install of installs) {
  const name = path.basename(install.source);
  if (!fs.existsSync(install.source)) continue;
  if (!byName.has(name)) byName.set(name, new Map());
  byName.get(name).set(path.relative(ROOT, install.source), md5(install.source));
}
for (const [name, copies] of byName) {
  if (copies.size < 2) continue;
  ok(`every patcher that installs ${name} installs the same bytes`, () => {
    const sums = new Set(copies.values());
    assert.strictEqual(sums.size, 1, `${copies.size} paths, ${sums.size} different md5s:\n${[...copies].map(([p, s]) => `      ${s}  ${p}`).join('\n')}`);
  });
}

/* ---- §3 every md5 a test pins is a file this tree has ------------------ */

/* Declared: a pin that CANNOT resolve to a file here, with the reason. A new
   entry is a decision somebody has to write down — which is the point. */
const DECLARED = new Map([
  ['f0ab7a38c5f7c4330a054e0b45ddf961', 'the RESULT of applying C10’s retention patcher, produced by the test itself; no unpatched file in this tree carries it'],
  ['21c49b549b22d642db3b8271cc277a3e', 'UserController.js after C7 then C6b/user, on 181’s 21 Sep bytes; the patched file is produced on the host, not stored here'],
  ['7039913a66eff03573243950c20b8c16', 'crm-integration-api as MEASURED on 181 before the patch; a live byte, not a tree file'],
  ['d30bd3c62170185e8edf1d673e73007d', 'UserController.js after C7 and before C6b/user — a mid-chain result the test produces itself'],
  ['2fb8b49946063191fd0cc822945631ad', 'campaignRoute.js after contact-center-authz’s queue-scope guard — the RESULT the test produces from 181’s f3cf7e79, and the pin that did not exist on 22 Sep when the pre-fix bytes crash-looped default-api. DEPLOY-CHAINS row 12a'],
]);

const testFiles = [];
const collect = (dir, keep) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      collect(full, keep || entry.name === 'tests');
    } else if (keep && /\.(c?js|mjs|ts|py|sh)$/.test(entry.name)) testFiles.push(path.relative(ROOT, full));
  }
};
collect(path.join(ROOT, 'tests'), true);
collect(BP, false);

const SELF = 'tests/test-module-parity-test.cjs';

/** A 32-hex literal only counts as a PIN when its line says it is an md5. */
function pinsIn(rel) {
  const out = [];
  fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n').forEach((line, i) => {
    if (!/md5/i.test(line)) return;
    for (const m of line.matchAll(/\b([0-9a-f]{32})\b/g)) out.push({ sum: m[1], line: i + 1 });
  });
  return out;
}

const unresolved = [];
for (const rel of testFiles) {
  if (rel === SELF) continue;
  for (const pin of pinsIn(rel)) {
    if (inTree.has(pin.sum) || DECLARED.has(pin.sum)) continue;
    unresolved.push(`${rel}:${pin.line}  ${pin.sum}`);
  }
}

ok('every md5 a test pins is either a file in this tree or declared with a reason', () => {
  assert.strictEqual(unresolved.length, 0,
    `${unresolved.length} pin(s) resolve to nothing here and are not declared:\n    ${unresolved.join('\n    ')}`);
});

ok('the declared list has no dead entries', () => {
  const alive = new Set();
  for (const rel of testFiles) for (const pin of pinsIn(rel)) alive.add(pin.sum);
  const dead = [...DECLARED.keys()].filter((sum) => !alive.has(sum));
  assert.strictEqual(dead.length, 0, `declared but no longer pinned anywhere: ${dead.join(', ')}`);
});

/* ---- §4 the controls --------------------------------------------------- */

ok('CONTROL: a pin of bytes this tree does not have is caught', () => {
  const invented = 'deadbeefdeadbeefdeadbeefdeadbeef';
  assert.ok(!inTree.has(invented) && !DECLARED.has(invented), 'the control md5 must be unknown for the control to mean anything');
});

ok('CONTROL: the md5 of a real file in this tree IS recognised', () => {
  const real = md5(path.join(ROOT, 'package.json'));
  assert.ok(inTree.has(real), 'the in-tree index cannot see a file that is plainly there');
});

ok('CONTROL: the pin reader ignores a 32-hex literal that is not called an md5', () => {
  const tmp = path.join(ROOT, 'tests', '__parity-control.cjs');
  fs.writeFileSync(tmp, 'const secret = "0123456789abcdef0123456789abcdef";\nconst pinned = "aaaabbbbccccddddeeeeffff00001111"; // md5\n');
  try {
    const found = pinsIn('tests/__parity-control.cjs').map((p) => p.sum);
    assert.deepStrictEqual(found, ['aaaabbbbccccddddeeeeffff00001111'], `read ${JSON.stringify(found)}`);
  } finally { fs.rmSync(tmp, { force: true }); }
});

console.log(`test/module parity: ${passed} passed, ${failed} failed (${installs.length} installed modules, ${testFiles.length} test files)`);
if (failed > 0) process.exitCode = 1;
