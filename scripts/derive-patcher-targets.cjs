#!/usr/bin/env node
/* Read a patcher and print every live file its OWN SOURCE names, one per line.
 *
 * WHY THIS EXISTS. `d6-menu-delete-keeps-routing` writes two live controllers
 * and neither had a row in docs/DEPLOY-CHAINS-RC2-2026-09-21.md, so the byte
 * proof was green while d6's positions were unmodelled and the deployer applied
 * it to bytes no ladder had ever produced. The list of files a package writes
 * must therefore be DERIVED from the package, never read off the document the
 * package is supposed to be checked against.
 *
 * The derivation is deliberately dumb and textual, so it works on a python
 * patcher, a shell apply script and an edit spec alike: every quoted string in
 * the file that LOOKS like a path under a service's dist. What a package only
 * READS (a cross-file dependency, a control file) is not distinguishable from
 * what it writes by looking at a string, so those are declared per package in
 * docs/deploy-order.json as `reads_only` and subtracted there, in writing.
 *
 *   node scripts/derive-patcher-targets.cjs <file> [<file> ...]
 *   node scripts/derive-patcher-targets.cjs --json <file> [<file> ...]
 */

const fs = require('fs');

/* The top-level directories a compiled service dist actually has. A string has
 * to start with one of these to count, which is what keeps `expected/...`,
 * `patchers/...` and `tests/...` out. */
const DIST_DIRS = new Set([
  'controllers', 'routers', 'services', 'middlewares', 'helpers', 'models',
  'constants', 'lib', 'repositories', 'src', 'migrations',
]);

const LOOKS_LIKE_PATH = /^\/?(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.(?:js|cjs|mjs|py)$/;

const derive = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  const found = new Set();
  /* double quoted, single quoted and shell-bare assignments all reduce to the
     same thing: a run of path characters between quotes. */
  for (const match of text.match(/(["'])[^"'\n]{4,200}?\1/g) || []) {
    const raw = match.slice(1, -1);
    if (!LOOKS_LIKE_PATH.test(raw)) continue;
    const rel = raw.replace(/^\/+/, '');
    const head = rel.split('/')[0];
    if (!DIST_DIRS.has(head)) continue;
    found.add(rel);
  }
  /* A path split across os.path.join("controllers", "Tenant", "X.js") is one
     path, and matching quoted runs alone would never see it. */
  for (const call of text.match(/os\.path\.join\(([^()]{0,300})\)/g) || []) {
    const parts = (call.match(/(["'])[^"'\n]*?\1/g) || []).map((s) => s.slice(1, -1));
    if (!parts.length) continue;
    const rel = parts.join('/').replace(/^\/+/, '');
    if (!LOOKS_LIKE_PATH.test(rel)) continue;
    if (!DIST_DIRS.has(rel.split('/')[0])) continue;
    found.add(rel);
  }
  /* `index.js` on its own is how the esl-manager scripts name their target. */
  if (/(["'])index\.js\1/.test(text)) found.add('index.js');
  return [...found].sort();
};

const argv = process.argv.slice(2);
const asJson = argv[0] === '--json';
const files = asJson ? argv.slice(1) : argv;
if (!files.length) {
  console.error('usage: derive-patcher-targets.cjs [--json] <patcher> [<patcher> ...]');
  process.exit(2);
}
const out = {};
for (const file of files) out[file] = derive(file);
if (asJson) console.log(JSON.stringify(out, null, 2));
else for (const [file, paths] of Object.entries(out)) for (const p of paths) console.log(`${file}\t${p}`);

module.exports = { derive };
