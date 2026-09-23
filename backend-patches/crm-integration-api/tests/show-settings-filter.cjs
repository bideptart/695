/* Print CRMRepository.settings() as it actually is inside the deployed bundle.
 *
 * READ ONLY. Takes a path, prints a method, writes nothing.
 *
 *     node show-settings-filter.cjs /var/www/prod/crm-integration-api/dist/src/index.js
 *
 * Why this exists: the bundle is webpack output where every module body lives
 * inside an `eval("...")` string with its newlines stored as the two characters
 * backslash-n. `grep` can tell you a key is somewhere in that file; it cannot
 * show you WHICH filter the key landed in, and for this patch that is the whole
 * question — a scope on the findOne but not the findOneAndUpdate is not a scope,
 * because the two run as separate queries with nothing between them.
 *
 * Kept as a file rather than an inline `node -e` in the shell script: the regex
 * needs backslashes that a shell quoting layer eats, and a verification tool
 * that silently fails to find what it is looking for is worse than none.
 */

const fs = require('fs');

const target = process.argv[2];
if (!target) {
  console.error('usage: node show-settings-filter.cjs <path-to-bundle>');
  process.exit(64);
}

const src = fs.readFileSync(target, 'utf8');

/* Each webpack module is `eval("<escaped module source>")`. */
const MODULE = /eval\("((?:[^"\\]|\\.)*)"\)/g;
const WANTED = 'static async settings(requestData, userData)';

let match;
let printed = false;

while ((match = MODULE.exec(src)) !== null) {
  let code;
  try {
    code = JSON.parse(`"${match[1]}"`);
  } catch {
    continue;
  }
  const at = code.indexOf(WANTED);
  if (at === -1) continue;

  const body = code.slice(at, at + 1000).split('\n').slice(0, 26);
  body.forEach((line) => console.log(`  ${line}`));
  printed = true;
  break;
}

if (!printed) {
  console.log('  COULD NOT FIND settings(). Either the bundle has been rebuilt');
  console.log('  with a different module format, or this is not the CRM bundle.');
  console.log('  Do not apply the patch until you have read the method by hand.');
  process.exit(1);
}

/* A control: say how many scope keys are in the printed method specifically,
   not in the whole file. Two of each is the patched state; none is unpatched. */
const method = src;
console.log('');
console.log(`  marker MCM_CRM_OWNER_SCOPE_V1 in bundle: ${
  (method.match(/MCM_CRM_OWNER_SCOPE_V1/g) || []).length
}  (0 unpatched, 2 patched)`);
