/* The Lane B suites, run exactly the way scripts/test-core-regressions.mjs runs
 * everything else — same esbuild invocation, same isolated temp fixture, same
 * propagation of failure.
 *
 * WHY THIS EXISTS, AND WHY IT IS NOT A SECOND GATE
 *
 * `npm run test:core` cannot run in this checkout, and the reason has nothing to
 * do with these three modules: src/lib/pricing-cards.ts imports CURRENCY_SYMBOL
 * and MONEY_LOCALE from src/lib/billing-money.ts, and the committed
 * billing-money.ts does not export them. esbuild fails on that file before any
 * test executes, so every suite in the gate reports nothing.
 *
 * That is not a billing bug and not this branch's. The WORKING COPY in the
 * shared checkout at /home/ucaas/mycountrymobile-web does export both — they are
 * on lines 36 and 38 of an uncommitted file. Somebody is holding it. It resolves
 * the moment they commit, and until they do, no agent can measure the gate.
 *
 * The three suites are wired into scripts/test-core-regressions.mjs in the same
 * change, so they run in the real gate from the moment it runs at all. This
 * script exists to measure them in the meantime and to say so honestly, rather
 * than to report a number the real gate did not produce.
 *
 * Delete it once the gate is green.
 */

import { mkdtempSync, mkdirSync, copyFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'unified-lane-b-'));
const tests = join(scratch, 'tests');
mkdirSync(tests);
symlinkSync(join(root, 'src'), join(scratch, 'src'), 'dir');

const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

const MODULES = ['effective-policy', 'location-clock', 'greeting-in-use'];

try {
  for (const name of MODULES) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`,
      '--bundle',
      '--platform=node',
      '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of MODULES) {
    copyFileSync(join(root, 'tests', `${name}-test.cjs`), join(tests, `${name}-test.cjs`));
  }
  for (const name of MODULES) {
    run(process.execPath, [join(tests, `${name}-test.cjs`)]);
  }
  console.log('Lane B suites passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
