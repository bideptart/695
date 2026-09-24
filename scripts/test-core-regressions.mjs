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
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'incoming-alert-visibility', 'person-profile-fields', 'recording-policy', 'conference-association', 'console-wrapup-sessions', 'console-live-session-groups']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'recording-policy-test.cjs', 'conference-association-test.cjs', 'console-wrapup-sessions-test.cjs', 'console-live-session-groups-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'recording-policy-test.cjs', 'conference-association-test.cjs', 'console-wrapup-sessions-test.cjs', 'console-live-session-groups-test.cjs']) {
    run(process.execPath, [join(tests, name)]);
  }
  // CA-B6: the five supervision/recording/transfer-scope policy fields and
  // their enforcement gate. This one has @/lib imports (settings-resolver,
  // company-rule-flags), unlike its neighbours in the loop above, so it is
  // bundled on its own with the alias those need.
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/supervision-recording-policy.ts', '--bundle', '--platform=node', '--format=cjs',
    '--alias:@=./src', `--outfile=${join(tests, 'supervision-recording-policy.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'supervision-recording-policy-test.cjs'), join(tests, 'supervision-recording-policy-test.cjs'));
  run(process.execPath, [join(tests, 'supervision-recording-policy-test.cjs')]);

  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* Opening Transfer or Add must not replace/disable the live call controls;
     a failed transfer start also leaves its panel open with no success toast. */
  run(process.execPath, [join(root, 'tests/phone-panel-nonblocking-test.cjs')]);
  run(process.execPath, [join(root, 'tests/phone-wrapup-notes-route-test.cjs')]);
  run(process.execPath, [join(root, 'tests/phone-socket-control-confirmation-test.cjs')]);
  run(process.execPath, [join(root, 'tests/dialpad-control-failures-test.cjs')]);
  // CA-Q16/CA-B3: AuditLogService.record() report/enforce switch, against the
  // real patched dist file (backend-patches/default-api/audit-write-failclosed).
  run(process.execPath, [join(root, 'backend-patches/default-api/audit-write-failclosed/tests/audit-write-failclosed.test.cjs')]);
  // CA-B6b: the server side CA-B6 was refuted for lacking - three dist
  // patchers (default-api resolver defaults, tenant-api save guard, the
  // switch's supervision_policy() helper) plus the mirror test tying all
  // four language copies of the registry together, plus the cross-language
  // parity suite extended to the five CA-B6 fields.
  run(process.execPath, [join(root, 'backend-patches/default-api/supervision-policy-defaults/tests/supervision-policy-defaults.test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/tenant-api/supervision-policy-save-guard/tests/supervision-policy-save-guard.test.cjs')]);
  run(process.execPath, [join(root, 'tests/supervision-policy-defaults-mirror-test.cjs')]);
  run(process.execPath, [join(root, 'tests/switch-resolver-parity-test.cjs')]);
  run('python3', [join(root, 'backend-patches/switch/supervision-policy-defaults/test_supervision_policy_defaults.py')]);
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
