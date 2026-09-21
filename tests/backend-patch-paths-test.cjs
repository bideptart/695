#!/usr/bin/env node
/* Every `backend-patches/...` path named in src/ must be a real path.
 *
 * PE-4-a: four of them were not. They were not decoration — they sat on the
 * honesty flags (`INVITE_REVOKE_LIVE`, the pronouns note, the version note) and
 * they are the instruction the next deployer or auditor follows. A pointer to a
 * directory that does not exist reads as "this was never built" and the work is
 * done twice, or as "somebody deleted it" and the flag is flipped on trust.
 *
 * Static and cheap on purpose: no compile, no network. It greps src/ for the
 * literal prefix and stats what it finds.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

let passed = 0;
let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${error.message}`);
  }
};

/* ---- collect ------------------------------------------------------------- */

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|css)$/.test(entry.name)) out.push(p);
  }
  return out;
};

/* Trailing punctuation is prose, not path: a sentence ends "…/README.md." and
   a backtick-quoted one ends "…/`". Stripped so a real file is not called
   missing because somebody wrote a full stop after it. */
const TRAILING = /[.,;:)`'"\]}]+$/;
const REFERENCE = /backend-patches\/[A-Za-z0-9._/-]+/g;

const found = new Map();
for (const file of walk(SRC)) {
  const text = fs.readFileSync(file, 'utf8');
  const matches = text.match(REFERENCE) || [];
  for (const raw of matches) {
    const cleaned = raw.replace(TRAILING, '').replace(/\/$/, '');
    if (!cleaned || cleaned === 'backend-patches') continue;
    if (!found.has(cleaned)) found.set(cleaned, new Set());
    found.get(cleaned).add(path.relative(ROOT, file));
  }
}

check('0.1 the scan actually found references', () => {
  assert.ok(found.size >= 10, `only ${found.size} backend-patches references found — did the scan break?`);
});

/* ---- THE CONTROL --------------------------------------------------------- */
/* A zero from a search proves nothing until the same search finds something we
   know is there, and fails on something we know is not. Both directions, because
   this test's whole job is to tell those apart. */

check('0.2 CONTROL a path known to exist is seen as existing', () => {
  const known = 'backend-patches/account-people-truth';
  assert.ok(
    fs.existsSync(path.join(ROOT, known)),
    `the control path ${known} is itself missing — fix the control`,
  );
});

check('0.3 CONTROL a path known NOT to exist is seen as missing', () => {
  const absent = 'backend-patches/definitely-not-a-package-20260921';
  assert.ok(
    !fs.existsSync(path.join(ROOT, absent)),
    'the negative control exists, so this test cannot tell present from absent',
  );
});

check('0.4 CONTROL the four PE-4-a paths are really gone from src/', () => {
  /* Named individually so that if somebody reintroduces one, the failure says
     which, rather than a generic "a path is missing". */
  for (const dead of [
    'backend-patches/invite-revoke',
    'backend-patches/invite-pending-role',
    'backend-patches/person-pronouns-visibility',
    'backend-patches/account-concurrency',
  ]) {
    assert.ok(
      !found.has(dead),
      `${dead} is referenced again from ${[...(found.get(dead) || [])].join(', ')} — it has never existed; the package is backend-patches/account-people-truth`,
    );
  }
});

/* ---- the assertion ------------------------------------------------------- */

/* One stale pointer in a byte-pinned twin; the real package is c12-structure-setups. Fix both twins, then delete this. */
const KNOWN_STALE = { 'backend-patches/default-api/c12-extension-pool': 'src/lib/extension-pool.ts' };
for (const [ref, file] of Object.entries(KNOWN_STALE)) {
  check(`0.5 the known-stale exception is still needed: ${ref}`, () => {
    assert.ok(found.has(ref) && [...found.get(ref)].includes(file), `${ref} is no longer named in ${file} — delete the exception`);
    assert.ok(!fs.existsSync(path.join(ROOT, ref)), `${ref} now exists — delete the exception`);
  });
}

const missing = [];
for (const [ref, files] of found) {
  if (KNOWN_STALE[ref]) continue;
  check(`exists: ${ref}`, () => {
    const abs = path.join(ROOT, ref);
    if (!fs.existsSync(abs)) {
      missing.push({ ref, files: [...files] });
      assert.fail(`${ref} does not exist; named in ${[...files].join(', ')}`);
    }
  });
}

if (missing.length) {
  console.error('');
  console.error('  Dangling backend-patches references:');
  for (const m of missing) console.error(`    ${m.ref}  <- ${m.files.join(', ')}`);
}

console.log(`backend-patch-paths: ${found.size} references checked, ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
