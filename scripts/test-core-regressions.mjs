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
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'save-confirmed', 'incoming-alert-visibility', 'person-profile-fields', 'rollout-registry', 'audit-outcome', 'custom-role-ceiling', 'role-model', 'contact-center-roles', 'company-settings-save', 'recording-policy', 'person-record-echo', 'effective-policy', 'location-clock', 'greeting-in-use', 'integration-health', 'person-transfer', 'account-record-save', 'personal-greetings-payload', 'build-env-contract', 'settings-lock', 'policy-instruction', 'voicemail-pin-policy', 'company-phone-rules', 'menu-skill-contract']) {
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
    /* The My Account and People truth lane. `invite-revoke` pulls in the axios
       client on its way past, which is why it is in this list rather than the
       plain one above. */
    ['account-concurrency', 'src/lib/account-concurrency.ts'],
    ['account-person-scope', 'src/lib/account-person-scope.ts'],
    ['account-url-tree', 'src/router/account-url-tree.ts'],
    ['people-screen', 'src/lib/people-screen.ts'],
    ['server-enforcement-truth', 'src/lib/server-enforcement-truth.ts'],
    ['invite-revoke', 'src/lib/invite-revoke.ts'],
  ]) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      entry, '--bundle', '--platform=node', '--format=cjs',
      '--inject:tests/browser-globals-stub.js',
      '--define:import.meta.env={}',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }

  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-live-fixture.json', 'role-model-test.cjs', 'contact-center-live-fixture.json', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'account-concurrency-test.cjs', 'account-url-tree-test.cjs', 'people-invite-truth-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-test.cjs', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'account-concurrency-test.cjs', 'account-url-tree-test.cjs', 'people-invite-truth-test.cjs']) {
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
  //   decisions  the three server refusals in backend-patches/account-people-truth
  //              (revoke, no-role-change-while-invited, the optional version),
  //              driven as pure functions with the database stubbed to throw.
  //   patcher    that package's dist patcher, run against the REAL bytes copied
  //              out of 181 — check, apply, idempotency, rollback with its md5
  //              verification, and a refusal when an anchor is not there.
  for (const script of [
    'backend-patches/default-api/person-office-transfer/tests/parity.test.cjs',
    'backend-patches/default-api/migrations/greetings-backfill-20260920/tests/rehearsal.test.cjs',
    'backend-patches/account-people-truth/tests/decisions.test.cjs',
    'backend-patches/account-people-truth/tests/patcher.test.cjs',
    /* express    the same three middlewares MOUNTED on a real Express app and
                  driven over a loopback socket: ordering, req.auth population,
                  the JSON body and the real status codes. The pure decisions
                  above cannot see any of that. Falls back to a node:http chain
                  runner where express does not resolve, and prints which. */
    'backend-patches/account-people-truth/tests/express.test.cjs',
  ]) {
    run(process.execPath, [join(root, script)]);
  }
  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* PE-7-a. The Roles screens may not claim more enforcement than was measured
     on 181. Run from the repo root because it reads the route census fixture
     and compiles the module itself. */
  run(process.execPath, [join(root, 'tests/server-enforcement-truth-test.cjs')]);
  /* PE-4-a. Every backend-patches/... path named in src/ must be a real
     directory. Four were not, and they sat on the honesty flags. */
  run(process.execPath, [join(root, 'tests/backend-patch-paths-test.cjs')]);
  /* MA-3-a. The Video menu row and the Video route must answer the same
     question. Run from the root because it drives the real adminSettingArr. */
  run(process.execPath, [join(root, 'tests/feature-gate-test.cjs')]);
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
