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
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'save-confirmed', 'incoming-alert-visibility', 'person-profile-fields', 'rollout-registry', 'audit-outcome', 'custom-role-ceiling', 'role-model', 'contact-center-roles', 'company-settings-save', 'recording-policy', 'person-record-echo', 'effective-policy', 'location-clock', 'greeting-in-use', 'integration-health', 'person-transfer']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-live-fixture.json', 'role-model-test.cjs', 'contact-center-live-fixture.json', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-test.cjs', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs']) {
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
  // Two suites that live beside the backend change they guard rather than in
  // tests/, because they are about a patch rather than about a src/lib module.
  // They are run from the repository root, not from the scratch fixture: each
  // one compiles or reads what it needs itself.
  //
  //   parity     the hand-written CommonJS twin shipped into default-api's dist
  //              must answer exactly as src/lib/person-transfer.ts does. A twin
  //              that drifts makes the screen offer a move the server refuses.
  //   rehearsal  the greetings backfill, run as logic over the six real blobs
  //              from 181: it changes what it should, twice changes nothing,
  //              and the reverse gets the bytes back.
  for (const script of [
    'backend-patches/default-api/person-office-transfer/tests/parity.test.cjs',
    'backend-patches/default-api/migrations/greetings-backfill-20260920/tests/rehearsal.test.cjs',
  ]) {
    run(process.execPath, [join(root, script)]);
  }
  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
