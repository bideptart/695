/* Does every platform route this console calls actually exist?
 *
 * The console is being written against a service that is still being merged, in
 * three branches that disagree with each other about what exists. A path typed
 * from memory, or one that moved between lanes, would look perfectly fine in
 * the editor and 404 in front of a customer-facing administrator.
 *
 * So: read the OpenAPI documents, read every platform route file, and fail on
 * any method+path the documents do not contain.
 *
 * There is no YAML parser in this repo and nothing may be installed, so the
 * documents are read with a small indentation scanner. A scanner that silently
 * found nothing would pass this test for the wrong reason, so it is checked
 * against controls first: paths that must be found, and one that must not.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

/* The generated documents are machine-written with fixed indentation: paths at
   two spaces, methods at four. */
function readOperations(file) {
  const found = new Set();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  if (text.includes('<<<<<<<') || text.includes('>>>>>>>')) return 'conflicted';
  const lines = text.split('\n');
  let inPaths = false;
  let current = null;
  for (const line of lines) {
    if (/^paths:\s*$/.test(line)) { inPaths = true; continue; }
    if (!inPaths) continue;
    if (/^\S/.test(line)) { inPaths = false; continue; }
    /* A path holding a {parameter} is quoted in the generated document; one
       without is not. Missing the quoted ones is what the controls caught. */
    const pathMatch = line.match(/^ {2}"?(\/[^"\s]*?)"?:\s*$/);
    if (pathMatch) { current = pathMatch[1]; continue; }
    const methodMatch = line.match(/^ {4}([a-z]+):\s*$/);
    if (methodMatch && current && METHODS.includes(methodMatch[1])) {
      found.add(`${methodMatch[1].toUpperCase()} ${current}`);
    }
  }
  return found;
}

const MAIN = '/home/ucaas/UCAAS/mcm-repos/platform-api/docs/openapi.yaml';

const DOCUMENTS = [
  ['platform-api main', MAIN],
  ['lane PA-6 cost and versions', '/home/ucaas/wt-platform-api-pa6-cost-versions/docs/openapi.yaml'],
  ['lane PA-8 ops', '/home/ucaas/wt-platform-api-pa8-ops/docs/openapi.yaml'],
];

console.log('  --- the documents ---');
const union = new Set();
const readDocuments = [];
const skipped = [];
for (const [name, file] of DOCUMENTS) {
  const ops = readOperations(file);
  if (ops === null) { skipped.push(`${name} (not present)`); console.log(`    SKIP  ${name}: not present`); continue; }
  if (ops === 'conflicted') {
    /* Somebody is merging it right now. Reading half a merge would invent
       endpoints that exist on neither side. */
    skipped.push(`${name} (mid-merge, conflict markers)`);
    console.log(`    SKIP  ${name}: unresolved merge markers, not read`);
    continue;
  }
  readDocuments.push(name);
  ops.forEach((op) => union.add(op));
  console.log(`    READ  ${name}: ${ops.size} operations`);
}

t('at least one document was readable', readDocuments.length > 0);

console.log('  --- the scanner works (controls) ---');
/* If these fail, a pass below would mean nothing. */
t('it finds a route everybody has', union.has('GET /auth/me'));
t('it finds one with a path parameter', union.has('POST /auth/sessions/{uuid}/revoke'));
t('it finds a DELETE', union.has('DELETE /identity/roles/{uuid}'));
t('it does not find one nobody has', !union.has('GET /auth/not-a-real-route'));
t('it did not read the request body as a path', !union.has('GET /data'));

console.log('  --- the console\'s platform routes ---');
/* Every platform route file. The legacy admin routes are not in this document
   and are deliberately not checked here. */
const ROUTE_DIRS = [
  path.join(ROOT, 'src/services/platform'),
  path.join(ROOT, 'src/components/platform'),
];

function walk(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/[Rr]outes?\.ts$/.test(entry.name)) out.push(full);
  }
  return out;
}

const routeFiles = ROUTE_DIRS.flatMap((dir) => walk(dir));
t('route files were found', routeFiles.length > 0);

const declared = [];
for (const file of routeFiles) {
  const text = fs.readFileSync(file, 'utf8');
  /* { METHOD: "POST", URL: "/invoices/{uuid}/void" } on one line or two. */
  const pattern = /METHOD:\s*"([A-Z]+)"\s*,\s*URL:\s*"([^"]+)"/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const [, method, url] = match;
    if (!url.startsWith('/')) continue; // a legacy admin route, not this contract
    declared.push({ method, url, file: path.relative(ROOT, file) });
  }
}

t('the console declares platform routes', declared.length > 0);
console.log(`    ...${declared.length} platform route declarations found`);

const missing = [];
const seen = new Set();
for (const route of declared) {
  const key = `${route.method} ${route.url}`;
  if (seen.has(key)) continue;
  seen.add(key);
  if (!union.has(key)) missing.push(`${key}   (${route.file})`);
}

if (missing.length) {
  console.log('\n  These routes are not in any document that was read:');
  missing.forEach((line) => console.log(`      ${line}`));
}
t('every route the console calls exists in the API documents', missing.length === 0);

/* The lanes are being merged into main. Once they all are, main alone should
   cover the console - and saying so is what proves the merge is complete from
   this side. Until then this reports the gap rather than hiding it. */
const mainOps = readOperations(MAIN);
if (mainOps && mainOps !== 'conflicted') {
  const notInMain = [...seen].filter((key) => !mainOps.has(key));
  if (notInMain.length) {
    console.log(`\n  ${notInMain.length} of ${seen.size} routes are not in merged main yet:`);
    notInMain.slice(0, 20).forEach((key) => console.log(`      ${key}`));
    console.log('  They are in a lane document that has not been merged.');
  }
  t('merged main alone covers every route the console calls', notInMain.length === 0);
} else {
  console.log('  Merged main could not be read on its own, so it was not checked separately.');
}

if (skipped.length) {
  console.log(`\n  Not read: ${skipped.join(', ')}`);
  console.log('  Run this again when the merge lands, against the merged document.');
}
console.log(`  Ran against: ${readDocuments.join(', ') || 'nothing'}`);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
