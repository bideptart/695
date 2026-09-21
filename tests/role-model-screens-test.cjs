#!/usr/bin/env node
/* Runs tests/role-model-screens.test.tsx — the C1/C3/C6/PE-5 controls rendered
 * to static HTML with react-dom/server.
 *
 * TWICE. Once with the server half absent, which is today, and once with it
 * present. A control that is honest in one state and lying in the other is
 * exactly the fault this lane exists to prevent, and a single run cannot see
 * it.
 *
 * The test is compiled fresh into a temporary directory each time rather than
 * read from a checked-in bundle, so a stale build cannot make this pass against
 * code that has moved. Four modules are aliased to the stubs in
 * tests/role-model-stubs/ — the capability probe, the user context, the API and
 * nothing else.
 *
 *     node tests/role-model-screens-test.cjs
 */
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'role-model-screens-test-'));
const bundle = join(scratch, 'role-model-screens.test.cjs');

const run = (program, args, env) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  run(join(root, 'node_modules/.bin/esbuild'), [
    'tests/role-model-screens.test.tsx',
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--jsx=automatic',
    '--log-level=warning',
    '--loader:.css=empty',
    '--loader:.svg=text',
    '--loader:.json=json',
    // @/lib/utils and the loader touch Audio, window, localStorage and
    // document.documentElement as they load.
    '--inject:./tests/role-model-stubs/browser-globals.js',
    // The bare "@" mapping must come last: esbuild takes the longest matching
    // alias, so each stub wins over it.
    '--alias:@/hooks/use-role-model-capability=./tests/role-model-stubs/use-role-model-capability.cjs',
    '--alias:@/hooks/use-user=./tests/role-model-stubs/use-user.cjs',
    '--alias:@/services/api=./tests/role-model-stubs/api.cjs',
    '--alias:@=./src',
    '--define:import.meta.env={}',
    `--outfile=${bundle}`,
  ]);

  /* The server half as it is today: undeployed. Every control must be
     read-only and must say so. */
  run(process.execPath, [bundle], { ROLE_MODEL_PRESENT: '0', ROLE_MODEL_OWNER: '1' });

  /* THE CONTROL. The same components, the same assertions, with the probe
     answering yes. Without this run, "the label is shown" would also pass on a
     build that could never take the label off. */
  run(process.execPath, [bundle], { ROLE_MODEL_PRESENT: '1', ROLE_MODEL_OWNER: '1' });

  console.log('Role-model screens: honest when absent, live when present.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // Created by mkdtemp above and holding only our own output.
  rmSync(scratch, { recursive: true, force: true });
}
