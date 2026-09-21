#!/usr/bin/env node
/* Runs tests/closed-hours-controls.test.tsx - the closed-hours controls
 * rendered to static HTML with react-dom/server, and counted.
 *
 * It compiles the test fresh into a temporary directory rather than reading a
 * checked-in bundle, so a stale .build.cjs can never make this pass against
 * code that is no longer there.
 *
 * TZ is forced to a third timezone - neither of the two the fixtures use - so
 * that a wall-clock string read in the BROWSER's zone (the D5 defect) produces
 * a different answer from one read in the object's zone. Without that the fix
 * and the defect would be indistinguishable.
 *
 *     node tests/closed-hours-controls-test.cjs
 */
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'closed-hours-controls-'));
const bundle = join(scratch, 'closed-hours-controls.test.cjs');

const run = (program, args, env) => {
  const result = spawnSync(program, args, {
    cwd: root,
    stdio: 'inherit',
    env: Object.assign({}, process.env, env || {}),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  run(join(root, 'node_modules/.bin/esbuild'), [
    'tests/closed-hours-controls.test.tsx',
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--jsx=automatic',
    '--log-level=warning',
    '--loader:.css=empty',
    '--loader:.svg=text',
    '--loader:.json=json',
    '--inject:./tests/browser-globals-stub.js',
    '--alias:@=./src',
    '--define:import.meta.env={}',
    `--outfile=${bundle}`,
  ]);
  /* Australia/Sydney is neither Asia/Kolkata nor America/New_York. */
  run(process.execPath, [bundle], { TZ: 'Australia/Sydney' });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // Created by mkdtemp above and holding only our own output.
  rmSync(scratch, { recursive: true, force: true });
}
