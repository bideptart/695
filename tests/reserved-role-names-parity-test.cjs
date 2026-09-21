#!/usr/bin/env node
/* C14, N4: the website, the server source and the file the dist patcher
 * installs must all answer the same question the same way.
 *
 * Before this, nothing in either tree loaded both sides. The website test
 * compared the website module against a hand-copied list, and the backend
 * harness compared the server source against the file it installs. Two
 * hand-copied lists cannot catch a divergence between them: changing one
 * side's trailing-digit rule from /[0-9]+$/ to /[0-9]$/ left both lists green,
 * because between them they only ever used one trailing digit.
 *
 * So this loads all THREE implementations and drives them from one shared
 * vector file, asserting that they agree on every spelling - not merely that
 * each is right on its own list.
 *
 *     node tests/reserved-role-names-parity-test.cjs
 *
 * Exit 0 = all three agree and are right. Exit 1 = a case failed.
 * Exit 2 = the harness could not run, which is a failure, not a pass.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { BYPASSES, CONTROLS } = require('./fixtures/reserved-role-name-vectors.cjs');

let ts = null;
for (const candidate of [
  path.join(ROOT, 'node_modules/typescript'),
  'typescript',
  '/home/ucaas/UCAAS/mcm-repos/default-api/node_modules/typescript',
]) {
  try { ts = require(candidate); break; } catch (error) { /* try the next */ }
}
if (!ts) {
  console.error('HARNESS: cannot load typescript');
  process.exit(2);
}

const loadTs = (relative) => {
  const file = path.join(ROOT, relative);
  if (!fs.existsSync(file)) {
    console.error(`HARNESS: no module at ${file}`);
    process.exit(2);
  }
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(file),
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, require);
  return mod.exports;
};

const C14 = 'backend-patches/default-api/c14-reserved-role-names';
const SIDES = [
  ['website', loadTs('src/lib/reserved-role-names.ts')],
  ['server source', loadTs(`${C14}/src/lib/reservedRoleNames.ts`)],
  ['installed dist', require(path.join(ROOT, C14, 'install/lib/reservedRoleNames.js'))],
];

let pass = 0;
let fail = 0;
const t = (name, ok, detail = '') => {
  if (ok) pass += 1; else fail += 1;
  console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n          ${detail}`}`);
};

for (const [name, module_] of SIDES) {
  if (typeof module_.roleNameRefusal !== 'function' || typeof module_.roleNameSkeleton !== 'function') {
    console.error(`HARNESS: ${name} does not export roleNameRefusal and roleNameSkeleton`);
    process.exit(2);
  }
}

console.log(`\n  [${BYPASSES.length} spellings, refused by all ${SIDES.length} implementations]`);
for (const [label, name] of BYPASSES) {
  const answers = SIDES.map(([, module_]) => module_.roleNameRefusal(name));
  t(`${label} is refused everywhere`, answers.every(Boolean),
    SIDES.map(([side], index) => `${side}=${JSON.stringify(answers[index])}`).join('  '));
  t(`${label}: all three give the SAME reason`,
    new Set(answers.map((answer) => String(answer))).size === 1,
    SIDES.map(([side], index) => `${side}=${JSON.stringify(answers[index])}`).join('  '));
  const skeletons = SIDES.map(([, module_]) => module_.roleNameSkeleton(name));
  t(`${label}: all three reduce it to the same skeleton`,
    new Set(skeletons).size === 1, JSON.stringify(skeletons));
}

console.log(`\n  [CONTROL: ${CONTROLS.length} real names, accepted by all ${SIDES.length}]`);
for (const name of CONTROLS) {
  const answers = SIDES.map(([, module_]) => module_.roleNameRefusal(name));
  t(`${JSON.stringify(name)} is accepted everywhere`, answers.every((answer) => answer === null),
    SIDES.map(([side], index) => `${side}=${JSON.stringify(answers[index])}`).join('  '));
}

/* The lists themselves must not rot into something that proves nothing. */
console.log('\n  [CONTROL: the vector file still has teeth]');
t('the bypass list covers more than one trailing digit',
  BYPASSES.some(([, name]) => /\d{2,}$/.test(name)),
  'a single-digit-only list cannot see a /[0-9]+$/ -> /[0-9]$/ mutation');
for (const codePoint of [0x2060, 0xfeff, 0x3000, 0x00ad]) {
  const char = String.fromCodePoint(codePoint);
  t(`the bypass list covers U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
    BYPASSES.some(([, name]) => name.includes(char)));
}
t('the control list is not all ASCII, so "write it in English" would fail',
  CONTROLS.some((name) => /[^\x20-\x7e]/.test(name)));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
