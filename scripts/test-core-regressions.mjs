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
// The feature-table suite checks itself against the writer sweep read off 181,
// which is checked in beside the backend patch rather than under src/.
symlinkSync(join(root, 'backend-patches'), join(scratch, 'backend-patches'), 'dir');
const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'save-confirmed', 'incoming-alert-visibility', 'person-profile-fields', 'rollout-registry', 'audit-outcome', 'custom-role-ceiling', 'role-model', 'contact-center-roles', 'company-settings-save', 'recording-policy', 'person-record-echo', 'effective-policy', 'location-clock', 'greeting-in-use', 'integration-health', 'person-transfer', 'account-record-save', 'personal-greetings-payload', 'build-env-contract', 'settings-lock', 'policy-instruction', 'voicemail-pin-policy', 'company-phone-rules', 'menu-skill-contract', 'company-apply-push', 'company-apply-scope', 'role-templates', 'settings-features', 'settings-resolver', 'locked-field-guard']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  /* Modules that do NOT live in src/lib, or that pull in @/lib/utils on their
     way past. The account-page save builders are the reason: proving that
     saving one section cannot erase another means running each page's REAL
     payload builder, and three of them sit beside their screen rather than in
     lib. Two extra esbuild flags make them loadable under plain node —
     tests/browser-globals-stub.js for the `Audio` and `window` that utils
     touches at import time, and an empty `import.meta.env`, which is undefined
     in a CommonJS bundle and is read by getEnv() the moment utils loads.
     Neither flag is applied to the list above, so nothing already passing here
     changes shape. */
  for (const [name, entry] of [
    ['preferences-payload', 'src/pages/settings/general/preferences-payload.ts'],
    ['profile-update-payload', 'src/pages/settings/basic-info/profile-update-payload.ts'],
    ['call-forwarding-record', 'src/lib/call-forwarding-record.ts'],
    ['account-section-isolation', 'src/lib/account-section-isolation.ts'],
    ['notification-settings-payload', 'src/lib/notification-settings-payload.ts'],
  ]) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      entry, '--bundle', '--platform=node', '--format=cjs',
      '--inject:tests/browser-globals-stub.js',
      '--define:import.meta.env={}',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }

  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-live-fixture.json', 'role-model-test.cjs', 'contact-center-live-fixture.json', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'company-apply-push-test.cjs', 'company-apply-scope-test.cjs', 'role-templates-test.cjs', 'settings-features-test.cjs', 'settings-resolver-test.cjs', 'locked-field-guard-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-test.cjs', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'company-apply-push-test.cjs', 'company-apply-scope-test.cjs', 'role-templates-test.cjs', 'settings-features-test.cjs', 'settings-resolver-test.cjs', 'locked-field-guard-test.cjs']) {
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
  //   c5 parity   the browser resolver and the default-api one, compared over
  //               the whole 288-case truth table. Two copies of the cascade
  //               that decides call recording is two things to keep in step.
  //   c5 refusal  the REAL CompanyPolicyLock bytes off 181, run through this
  //               package's own patcher and driven as Express drives it, with
  //               an allowed case beside every denied one.
  for (const script of [
    'backend-patches/default-api/person-office-transfer/tests/parity.test.cjs',
    'backend-patches/default-api/migrations/greetings-backfill-20260920/tests/rehearsal.test.cjs',
    'backend-patches/default-api/c5-settings-resolver/tests/parity.test.cjs',
    'backend-patches/default-api/c5-settings-resolver/tests/lock-refusal.test.cjs',
    //   c5 caller id  the REAL DidController bytes off 181, patched by this
    //                 package's own patcher: an admin assigning a number may
    //                 change a locked Default Caller ID, and may not do it
    //                 without an audit entry saying so.
    'backend-patches/default-api/c5-settings-resolver/tests/did-caller-id.test.cjs',
    //   apply scope  the endpoint behind "who does this apply to?": one
    //                transaction, idempotent by content, and it re-decides for
    //                itself which rules a run may touch.
    'backend-patches/default-api/c5-apply-scope/tests/apply-scope.test.cjs',
    //   c6 patchers   the four dist patchers driven end to end against copies
    //                 of the real live bytes: --check writes nothing (with the
    //                 control that --apply does), --apply backs up in the same
    //                 step, a second --apply is a no-op, --rollback is verified
    //                 both before and after, a foreign file is refused, and
    //                 the DidController patcher refuses to run before C5.
    'backend-patches/default-api/c6-governed-writers/tests/patcher-contract.test.cjs',
    //   c6 writers    the guard the patchers install, plus the PATCHED
    //                 unassignDidNumber cut out of the live bytes and executed.
    //                 Every locked case is paired with an unlocked control, and
    //                 the whole suite is re-run against a deliberately broken
    //                 guard that must fail it.
    'backend-patches/default-api/c6-governed-writers/tests/governed-writers.test.cjs',
    //   c6 retention  a contact centre's own voicemail retention, against C10's
    //                 REAL module loaded from its branch: company 30 days and a
    //                 contact centre on 365 keeps its day-31 message, a
    //                 personal mailbox does not, a legal hold beats both, and
    //                 an unreachable MongoDB purges nothing it cannot resolve.
    'backend-patches/default-api/c6-governed-writers/tests/queue-retention.test.cjs',
  ]) {
    run(process.execPath, [join(root, script)]);
  }
  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* 375px. Reads the real markup, and RENDERS the locked control under jsdom at
     a phone viewport when jsdom is reachable. jsdom is not in package.json and
     node_modules is a read-only symlink, so the render half announces itself as
     skipped rather than passing silently; set JSDOM_PATH to run it. */
  run(process.execPath, [join(root, 'tests/narrow-viewport-test.cjs')]);
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
