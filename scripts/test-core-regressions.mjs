import { mkdtempSync, mkdirSync, copyFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Never trust checked-in generated test bundles. Compile the current source
// into an isolated fixture so concurrent builds cannot overwrite each other.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'unified-core-regressions-'));
const tests = join(scratch, 'tests');
mkdirSync(tests);
symlinkSync(join(root, 'src'), join(scratch, 'src'), 'dir');
const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'pricing-cards', 'save-confirmed-dnd', 'save-confirmed', 'incoming-alert-visibility', 'person-profile-fields', 'rollout-registry', 'audit-outcome']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs']) {
    run(process.execPath, [join(tests, name)]);
  }
  /* The backend twin of the audit-outcome decision, and the patched
     middleware driven as Express drives it. Plain CommonJS against the real
     dist files in backend-patches/default-api/audit-outcome/, so they need no
     bundling - but they do belong in the same gate as the specification they
     have to agree with. A specification and an implementation that were never
     compared are two opinions, not one answer. */
  for (const name of ['audit-outcome-dist.test.cjs', 'audit-trail-dist.test.cjs']) {
    run(process.execPath, [join(root, 'backend-patches/default-api/audit-outcome/tests', name)]);
  }

  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
