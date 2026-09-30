#!/usr/bin/env node
/* Runs tests/pricing-page.test.tsx - the public pricing page rendered to
 * static HTML with react-dom/server.
 *
 * It compiles the test fresh into a temporary directory rather than reading a
 * checked-in bundle, so a stale .build.cjs can never make this pass against
 * code that is no longer there. Two modules are aliased to the stubs in
 * tests/pricing-stubs/: the plan-list hook and the organisation hook. Nothing
 * else is replaced.
 *
 *     node tests/pricing-page-test.cjs
 */
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'pricing-page-test-'));
const bundle = join(scratch, 'pricing-page.test.cjs');

const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  run(join(root, 'node_modules/.bin/esbuild'), [
    'tests/pricing-page.test.tsx',
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--jsx=automatic',
    '--log-level=warning',
    '--loader:.css=empty',
    '--loader:.svg=text',
    '--loader:.json=json',
    // @/lib/utils touches Audio, window and localStorage as it loads.
    '--inject:./tests/browser-globals-stub.js',
    // The bare "@" mapping must come last-resort; esbuild takes the longest
    // matching alias, so the two stubs win over it.
    '--alias:@/hooks/common=./tests/pricing-stubs/hooks-common.cjs',
    '--alias:@/hooks/use-organisation=./tests/pricing-stubs/use-organisation.cjs',
    '--alias:@=./src',
    // import.meta has no meaning in a CommonJS bundle; the page only reads it
    // for asset URLs it does not use here.
    '--define:import.meta.env={}',
    `--outfile=${bundle}`,
  ]);
  run(process.execPath, [bundle]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // Created by mkdtemp above and holding only our own output.
  rmSync(scratch, { recursive: true, force: true });
}
