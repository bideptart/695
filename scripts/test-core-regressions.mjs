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
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'incoming-alert-visibility', 'person-profile-fields', 'custom-role-ceiling', 'role-model', 'contact-center-roles', 'account-role-model', 'per-company-role-tree']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-live-fixture.json', 'role-model-test.cjs', 'contact-center-live-fixture.json', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'account-role-model-test.cjs', 'per-company-role-tree-test.cjs', 'patch-marker-rollback-test.cjs', 'logout-gate-superset-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-test.cjs', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'account-role-model-test.cjs', 'per-company-role-tree-test.cjs', 'patch-marker-rollback-test.cjs', 'logout-gate-superset-test.cjs']) {
    run(process.execPath, [join(tests, name)]);
  }
  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* D-1 and D-8. Both read files beside themselves (the dist patcher, the real
     live bytes, the source patch), so they run from the repo, not the fixture. */
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/settings-privilege-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/monitor-scope-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/capability-contract-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/contract-app-test.cjs')]);
  /* D-8. The dist patchers, exercised against local copies of the real live
     bytes: dry-run, apply, re-apply, two-phase rollback, foreign tree, then
     every module loaded inside a replica of the live tree. */
  run('bash', [join(root, 'backend-patches/c1-guard-dist/exercise/run-lifecycle.sh')]);
  run('bash', [join(root, 'backend-patches/c1-guard-dist/exercise/run-after-d1.sh')]);
  /* S-3/C2. The three halves of the monitoring chain meet on ONE field, checked
     by applying all of them to copies of the real live bytes. The switch half's
     own allowed/denied pairs run inside run-lifecycle.sh above. */
  run('bash', [join(root, 'backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh')]);
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
