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

/* The top-level directories a compiled service dist actually has. A path has to
 * START with one of these to count, which is what keeps `expected/...`,
 * `patchers/...` and `tests/...` out.
 *
 * `src` is NOT here. Three services (socket-api, crm-integration-api,
 * chat-api) really do compile to dist/src/, and the caller adds `src` for
 * those; for everyone else a `src/...` string in a patcher is the package's
 * own TypeScript twin, which is not a live file. Allowing it everywhere made
 * c5's source twin look like a dist file with a missing ladder row. */
const DIST_DIRS = [
  'controllers', 'routers', 'services', 'middlewares', 'helpers', 'models',
  'constants', 'lib', 'repositories',
];

/* Anchored at the END of the quoted string, so `$DIST/controllers/X.js`,
 * `dist/controllers/X.js` and `/var/www/prod/default-api/dist/controllers/X.js`
 * all reduce to the same relative path, and prose that merely mentions a
 * directory does not. */
const suffixRe = (dirs) => new RegExp(
  `(?:^|/)((?:${dirs.join('|')})/[A-Za-z0-9_./-]+\\.(?:js|cjs|mjs|py))$`,
);

const derive = (file, options = {}) => {
  const dirs = DIST_DIRS.concat(options.allowSrc ? ['src'] : []);
  const tail = suffixRe(dirs);
  const text = fs.readFileSync(file, 'utf8');
  const found = new Set();
  /* double quoted, single quoted and shell-bare assignments all reduce to the
     same thing: a run of path characters between quotes. */
  for (const match of text.match(/(["'])[^"'\n]{4,200}?\1/g) || []) {
    const raw = match.slice(1, -1);
    const hit = tail.exec(raw);
    if (!hit) continue;
    if (hit[1].includes('..')) continue;
    found.add(hit[1]);
  }
  /* A path split across os.path.join("controllers", "Tenant", "X.js") is one
     path, and matching quoted runs alone would never see it. */
  for (const call of text.match(/os\.path\.join\(([^()]{0,300})\)/g) || []) {
    const parts = (call.match(/(["'])[^"'\n]*?\1/g) || []).map((s) => s.slice(1, -1));
    if (!parts.length) continue;
    const rel = parts.join('/');
    const hit = tail.exec(rel);
    if (!hit || hit[1].includes('..')) continue;
    found.add(hit[1]);
  }
  /* `index.js` on its own is how the esl-manager scripts name their target. */
  if (/(["'])index\.js\1/.test(text)) found.add('index.js');
  return [...found].sort();
};

module.exports = { derive };

/* Required as a library by scripts/check-deploy-order-complete.cjs, so the CLI
   must not run on import - it read process.argv and died on a directory. */
if (require.main === module) {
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
}
