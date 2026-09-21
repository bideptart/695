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
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'save-confirmed', 'incoming-alert-visibility', 'person-profile-fields', 'rollout-registry', 'audit-outcome', 'custom-role-ceiling', 'role-model', 'contact-center-roles', 'company-settings-save', 'recording-policy', 'person-record-echo', 'effective-policy', 'location-clock', 'greeting-in-use', 'integration-health', 'person-transfer', 'account-record-save', 'personal-greetings-payload', 'build-env-contract', 'settings-lock', 'policy-instruction', 'voicemail-pin-policy', 'company-phone-rules', 'menu-skill-contract', 'extension-pool', 'manager-line', 'caller-id-name', 'default-office', 'contact-centre-licences', 'room-operators', 'number-destination']) {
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

  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-live-fixture.json', 'role-model-test.cjs', 'contact-center-live-fixture.json', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'extension-pool-test.cjs', 'manager-line-test.cjs', 'caller-id-name-test.cjs', 'default-office-test.cjs', 'contact-centre-licences-test.cjs', 'room-operators-test.cjs', 'number-destination-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-test.cjs', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'extension-pool-test.cjs', 'manager-line-test.cjs', 'caller-id-name-test.cjs', 'default-office-test.cjs', 'contact-centre-licences-test.cjs', 'room-operators-test.cjs', 'number-destination-test.cjs']) {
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
  //   twin-drift  the six C12 decision modules exist in this repo and again in
  //              default-api. This fails the moment one moves without the other,
  //              which is how a screen starts allowing what the server refuses.
  //   permission-keys  C12's guard keys, against the SHAPES of the 24 real
  //              permission trees read off 181. Two of the shapes the live
  //              routes beside C12 use resolve in none of them.
  //   drive-c12-services  the three C12 services compiled from their real
  //              TypeScript and driven with fake models: allowed/denied pairs,
  //              a refusal must write nothing, and a mutant build with the
  //              licence ceiling removed must let through what the real one
  //              refuses.
  //   install-resolves  every file the C12 dist package installs, loaded inside
  //              a replica of 181's live dist made from the real bytes, with
  //              every require path and every symbol checked against what the
  //              live module really exports. Two mutants prove the checker can
  //              fail.
  //   install-patcher  install_c12.py through every mode against a throwaway
  //              copy of that tree: the dry run writes nothing, apply is
  //              idempotent, rollback returns every md5, and each refusal has
  //              an acceptance beside it.
  //   install-http  the installed routes over a real socket through the real
  //              RoleGuard, PermissionGuard and AuditTrail, driving the ten
  //              allowed/denied pairs. A refusal must leave the write log empty
  //              and campaign-api uncalled; a mutant with the licence gate
  //              removed must let the refused roster through.
  for (const script of [
    'backend-patches/default-api/person-office-transfer/tests/parity.test.cjs',
    'backend-patches/default-api/migrations/greetings-backfill-20260920/tests/rehearsal.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/twin-drift.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/permission-keys.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/drive-c12-services.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/install-resolves.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/install-patcher.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/install-http.test.cjs',
  ]) {
    run(process.execPath, [join(root, script)]);
  }
  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* src/lib/c12-api.ts: the probe's status map, and the envelope every C12
     screen reads its answer out of. Spawned rather than bundled because it
     needs @/services/api aliased to a stub. It found the shipped readers
     unwrapping one level too few, which returned undefined for every field
     with no error anywhere. */
  run(process.execPath, [join(root, 'tests/c12-api-test.cjs')]);
  /* The six C12 screens read as text: every control is behind the probe, every
     one that stays visible when the server has not got the routes still wears
     the honest label, and nobody writes a softer wording of a sentence that
     has one place. Static on purpose, and says so. */
  run(process.execPath, [join(root, 'tests/c12-screens-test.cjs')]);
  /* The two C12 switch packages, run as the switch would import them. They are
     Python, so they cannot be bundled into the fixture above; they are spawned
     from the repository root and import nothing but their own module. Both
     exist because a TypeScript module agreeing with itself proves nothing
     about what fs-xml-api does with the same inputs. */
  for (const script of [
    'backend-patches/fs-xml-api/c12-caller-id-name/tests/test_resolver.py',
    'backend-patches/fs-xml-api/c12-room-operators/tests/test_room_members.py',
  ]) {
    run('python3', [join(root, script)]);
  }
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
