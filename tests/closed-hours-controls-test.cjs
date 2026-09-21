#!/usr/bin/env node
/* Runs tests/closed-hours-controls.test.tsx - the REAL office, department and
 * contact-centre editors rendered to static HTML with react-dom/server, and
 * the closed-hours controls on them counted.
 *
 * It compiles the test fresh into a temporary directory rather than reading a
 * checked-in bundle, so a stale .build.cjs can never make this pass against
 * code that is no longer there.
 *
 * Three modules are replaced, and nothing else:
 *   - @/services/api and @/hooks/use-user, answered from memory;
 *   - @/components/ui/dialog, whose portal react-dom/server draws as nothing,
 *     so an open dialog would otherwise be invisible to a static render;
 *   - @/components/common-settings, by a recorder that keeps the prop the real
 *     editor passes and renders the REAL opening-hours dialog with it.
 * The three editors, the dialog, ForwardingActions and the Open/Closed panel
 * are all the real ones.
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
    '--loader:.png=text',
    '--loader:.webp=text',
    '--loader:.jpg=text',
    '--loader:.jpeg=text',
    '--loader:.gif=text',
    '--loader:.mp3=text',
    '--loader:.mp4=text',
    '--loader:.wav=text',
    '--loader:.woff=text',
    '--loader:.woff2=text',
    '--loader:.ttf=text',
    '--inject:./tests/closed-hours-stubs/browser-globals.js',
    // esbuild takes the LONGEST matching alias, so each of these wins over the
    // shorter prefix below it.
    '--alias:@/services/api/axios=./src/services/api/axios',
    '--alias:@/components/common-settings/schema=./src/components/common-settings/schema',
    '--alias:@/components/common-settings/constants=./src/components/common-settings/constants',
    '--alias:@/components/common-settings/regional-dialog=./src/components/common-settings/regional-dialog',
    '--alias:@/components/common-settings/voicemail-dialog=./src/components/common-settings/voicemail-dialog',
    '--alias:@/components/common-settings=./tests/closed-hours-stubs/common-settings-recorder.tsx',
    '--alias:@/components/ui/dialog=./tests/closed-hours-stubs/dialog.tsx',
    '--alias:@/hooks/use-user=./tests/closed-hours-stubs/use-user.cjs',
    '--alias:@/services/api=./tests/closed-hours-stubs/api.cjs',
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
