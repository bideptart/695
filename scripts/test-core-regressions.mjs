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
/* Exit 77 is a DECLARED skip (see tests/gate-skip.cjs). It is counted and
   printed in the closing summary, never swallowed. Anything else non-zero
   still fails the gate. */
const GATE_SKIP_CODE = 77;
const skipped = [];
const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status === GATE_SKIP_CODE) {
    skipped.push(args[args.length - 1] ?? program);
    return;
  }
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'save-confirmed', 'incoming-alert-visibility', 'person-profile-fields', 'rollout-registry', 'audit-outcome', 'custom-role-ceiling', 'role-model', 'contact-center-roles', 'company-settings-save', 'recording-policy', 'person-record-echo', 'effective-policy', 'location-clock', 'greeting-in-use', 'integration-health', 'person-transfer', 'account-record-save', 'personal-greetings-payload', 'build-env-contract', 'settings-lock', 'policy-instruction', 'voicemail-pin-policy', 'company-phone-rules', 'menu-skill-contract', 'reserved-role-names', 'change-log', 'menu-numbers', 'points-here', 'account-role-model', 'per-company-role-tree', 'role-model-capability', 'group-words', 'room-membership-rule', 'routing-options', 'routing-capability', 'company-apply-push', 'company-apply-scope', 'role-templates', 'settings-features', 'settings-resolver', 'locked-field-guard', 'voicemail-cascade', 'voicemail-retention', 'voicemail-mailbox', 'voicemail-grants', 'ring-and-voicemail', 'company-ring-time', 'voicemail-listen-capability', 'extension-pool', 'manager-line', 'caller-id-name', 'default-office', 'contact-centre-licences', 'room-operators', 'number-destination', 'department-mailbox', 'call-control-refusal']) {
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

  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-live-fixture.json', 'role-model-test.cjs', 'contact-center-live-fixture.json', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'reserved-role-names-test.cjs', 'change-log-test.cjs', 'menu-numbers-test.cjs', 'points-here-test.cjs', 'account-role-model-test.cjs', 'per-company-role-tree-test.cjs', 'patch-marker-rollback-test.cjs', 'logout-gate-superset-test.cjs', 'recordings-scope-test.cjs', 'ai-recap-scope-test.cjs', 'role-model-capability-test.cjs', 'role-model-contract-test.cjs', 'routing-options-test.cjs', 'routing-capability-test.cjs', 'company-apply-push-test.cjs', 'company-apply-scope-test.cjs', 'role-templates-test.cjs', 'settings-features-test.cjs', 'settings-resolver-test.cjs', 'locked-field-guard-test.cjs', 'voicemail-cascade-test.cjs', 'voicemail-retention-cascade-test.cjs', 'group-mailbox-test.cjs', 'voicemail-grants-test.cjs', 'ring-and-voicemail-test.cjs', 'account-concurrency-test.cjs', 'account-url-tree-test.cjs', 'people-invite-truth-test.cjs', 'extension-pool-test.cjs', 'manager-line-test.cjs', 'caller-id-name-test.cjs', 'default-office-test.cjs', 'contact-centre-licences-test.cjs', 'room-operators-test.cjs', 'number-destination-test.cjs', 'voicemail-access-test.cjs', 'department-mailbox-test.cjs', 'call-control-refusal-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'save-confirmed-test.cjs', 'rollout-registry-test.cjs', 'audit-outcome-test.cjs', 'custom-role-ceiling-test.cjs', 'role-model-test.cjs', 'contact-center-roles-test.cjs', 'contact-center-connect-test.cjs', 'contact-center-queue-authz-test.cjs', 'company-settings-save-test.cjs', 'recording-policy-test.cjs', 'person-record-echo-test.cjs', 'effective-policy-test.cjs', 'location-clock-test.cjs', 'greeting-in-use-test.cjs', 'integration-health-test.cjs', 'person-transfer-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs', 'settings-lock-test.cjs', 'policy-instruction-test.cjs', 'voicemail-pin-policy-test.cjs', 'company-phone-rules-test.cjs', 'menu-skill-contract-test.cjs', 'reserved-role-names-test.cjs', 'change-log-test.cjs', 'menu-numbers-test.cjs', 'points-here-test.cjs', 'account-role-model-test.cjs', 'per-company-role-tree-test.cjs', 'patch-marker-rollback-test.cjs', 'logout-gate-superset-test.cjs', 'recordings-scope-test.cjs', 'ai-recap-scope-test.cjs', 'role-model-capability-test.cjs', 'role-model-contract-test.cjs', 'routing-options-test.cjs', 'routing-capability-test.cjs', 'company-apply-push-test.cjs', 'company-apply-scope-test.cjs', 'role-templates-test.cjs', 'settings-features-test.cjs', 'settings-resolver-test.cjs', 'locked-field-guard-test.cjs', 'voicemail-cascade-test.cjs', 'voicemail-retention-cascade-test.cjs', 'group-mailbox-test.cjs', 'voicemail-grants-test.cjs', 'ring-and-voicemail-test.cjs', 'account-concurrency-test.cjs', 'account-url-tree-test.cjs', 'people-invite-truth-test.cjs', 'extension-pool-test.cjs', 'manager-line-test.cjs', 'caller-id-name-test.cjs', 'default-office-test.cjs', 'contact-centre-licences-test.cjs', 'room-operators-test.cjs', 'number-destination-test.cjs', 'voicemail-access-test.cjs', 'department-mailbox-test.cjs', 'call-control-refusal-test.cjs']) {
    run(process.execPath, [join(tests, name)]);
  }
  /* The backend twin of the audit-outcome decision, and the patched
     middleware driven as Express drives it. Plain CommonJS against the real
     dist files in backend-patches/default-api/audit-outcome/, so they need no
     bundling - but they do belong in the same gate as the specification they
     have to agree with. A specification and an implementation that were never
     compared are two opinions, not one answer. */
  for (const name of ['audit-outcome-dist.test.cjs', 'audit-trail-dist.test.cjs', 'audit-reason-dist.test.cjs']) {
    run(process.execPath, [join(root, 'backend-patches/default-api/audit-outcome/tests', name)]);
  }
  /* The queue-reach cache, measured against the real dist bytes rather than
     asserted. It patches its own copy, so it reads the package from the
     repository root and is not copied into the scratch fixture. */
  run(process.execPath, [join(root, 'tests/reach-cache-bench.cjs')]);
  /* entity_uuid  the column MEDIA_RULES writes a recording FILE NAME into is
     varchar(36), so every recordings.play insert on 181 throws "Data too long"
     and C9 records nothing for recordings. The widening is rehearsed on a real
     MySQL 8.4 server built from 181's own SHOW CREATE TABLE: the failure
     reproduced, the fix proven, a second up a no-op, and down REFUSING while a
     value would not fit. SKIPS where docker or the image is missing. */
  run(process.execPath, [join(root, 'backend-patches/default-api/audit-outcome/tests/entity-uuid-width.test.cjs')]);
  /* C10's two Python suites. The switch half of voicemail is Python on the
     switch, and its patchers are Python too, so there is no honest way to make
     either of them a .cjs — and leaving them out of the gate would mean the
     only proof that a department's mailbox plays its own greeting lived in a
     file nobody runs.
       group_mailbox_test       C10 test 3, over the pure decision module the
                                patcher installs beside dialplan_service.py
       patcher_contract_test    all four patchers driven against LOCAL copies of
                                the real live bytes: check, apply, backup,
                                idempotence, rollback, and a foreign file refused
     `python3` is a hard requirement, not a soft one. A suite that skips itself
     when its interpreter is missing is not a gate. */
  for (const name of ['group_mailbox_test.py', 'patcher_contract_test.py']) {
    run('python3', [join(root, 'backend-patches/c10-voicemail-levels/tests', name)]);
  }
  /* C14's two Python suites, for the same reason C10's are here: what they test
     is Python on the switch, and there is no honest way to make either a .cjs.
       test_switch_policy_parity   the four edits, run over function bodies
                                   LIFTED OUT OF THE REAL ROUTER with `ast` —
                                   not a transcription of them — with the
                                   before/after diff counted as the control
       test_patcher_contract       the patcher driven against a local copy of
                                   the real CHAINED bytes: check writes nothing
                                   anywhere, apply/backup/idempotence/rollback,
                                   a foreign file refused with exit 3, and a
                                   file missing a marker it stacks on refused
                                   too, each with its allowed control */
  for (const name of ['test_switch_policy_parity.py', 'test_patcher_contract.py']) {
    run('python3', [join(root, 'backend-patches/switch/c14-switch-policy-parity', name)]);
  }
  /* The C4/C13 CLI trap. Both took the target as the first non-flag argument
     and stripped flags without their values, so `--accept-md5 <hex> <file>`
     read the HEX as the target. Drives both patchers in both argument orders
     against today's live bytes, with a missing target as the control. */
  run('python3', [join(root, 'backend-patches/switch/test_target_argument_order.py')]);
  /* PWG-1, the six default-api write routes that carry no middleware at all.
     The first suite is a PAIR harness over the real guard module: for every
     anonymous request that must be refused there is the legitimate internal
     caller that must still be allowed, in BOTH modes, plus a mutant the suite
     has to catch. The second drives the patcher against local copies of the
     real live bytes. The third is the control for the structural sweep - it
     proves the method finds a known-guarded route and a known-open one, so the
     count in docs/UNAUTHENTICATED-ROUTES-181-2026-09-21.md means something. */
  run(process.execPath, [join(root, 'backend-patches/default-api/public-write-guard/tests/public-write-guard-test.cjs')]);
  run('python3', [join(root, 'backend-patches/default-api/public-write-guard/tests/patcher_contract_test.py')]);
  run(process.execPath, [join(root, 'backend-patches/tenant-api/public-write-guard/tests/tenant-guard-parity-test.cjs')]);
  run(process.execPath, [join(root, 'tests/unauthenticated-sweep-test.mjs')]);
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
    /* S-2. Audit defect D-5: this defaulted to the pre-fix twin and exited 1
       with the word PWNED. It now drives the fixed file and keeps the pre-fix
       twin as case 9's control, which must still show the attack succeeding.
       Worth a place in the gate now that a bare run is deterministic. */
    'backend-patches/crm-integration-api/tests/crm-owner-scope-test.cjs',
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
    'backend-patches/account-people-truth/tests/decisions.test.cjs',
    'backend-patches/account-people-truth/tests/patcher.test.cjs',
    /* express    the same three middlewares MOUNTED on a real Express app and
                  driven over a loopback socket: ordering, req.auth population,
                  the JSON body and the real status codes. The pure decisions
                  above cannot see any of that. Falls back to a node:http chain
                  runner where express does not resolve, and prints which. */
    'backend-patches/account-people-truth/tests/express.test.cjs',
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
    /*  22 Sep 2026, final re-audit round.
        stamp strip   builds the WHOLE socket-api apply chain against the
                      replica, then enumerates every socket.on( acceptance
                      point in the patched bundle and asserts that every one
                      whose payload reaches one of esl-manager's eight
                      subjects removes the tenant stamp BEFORE it publishes -
                      or never reads the request at all, which is stronger.
                      It also drives the removal of the credential socket
                      login, with report mode and a typo as controls. */
    'tests/socket-stamp-strip-test.cjs',
    /*  live-bytes    every file an MD5SUMS names under a live-bytes folder must
                      be TRACKED. The bare `dist` rule in .gitignore hid the
                      dated reads of 181 three times, each time leaving the
                      bytes on one agent's disk only. A negation is not
                      self-checking; this is the check, with a planted name and
                      a known name as its two controls. */
    'tests/live-bytes-tracked-test.cjs',
    /*  pin-set order  two packages that write the same live file must not pin
                       each other as the predecessor. Derived from each
                       patcher's own accepted set plus the ORDER table in
                       backend-patches/default-api/tests/live-file-deploy-order.json.
                       This is the check that was missing when Stage 1 stopped
                       at Step 5b on 22 Sep; the pin sets that stopped it are
                       kept in the file as the control and must still fail. */
    'backend-patches/default-api/tests/pin-set-order-consistency.test.cjs',
    /*  deploy ORDER  the list of packages RC2 section 3 says to deploy, and the
                      list docs/deploy-order.json drives the proof from, must be
                      the same list in both directions. d6 was in section 3 all
                      along and in no ladder and no hop, and nothing compared
                      the two. A planted package and an undeclared token are the
                      two controls. */
    'tests/deploy-order-matches-rc2-test.cjs',
    /* A README that says "run this" must be naming a file that is here. The
       two C12 pre-flight reports and the three C12 migrations existed only
       inside a git bundle on deploy day. */
    'backend-patches/default-api/tests/readme-runnables-exist.test.cjs',
    /*  c12 reports  both pre-flight reports driven against a real MySQL 8.4,
                     on 181's pre-migration DDL and again after the migration.
                     The collisions report used to select a column its OWN
                     migration creates, so the gate was circular, and the
                     rejected promise held a socket open and looked like a
                     43-minute hang. Its controls are the failure banner and
                     `| tail -1`. SKIPS loudly without docker or mysql2. */
    'backend-patches/default-api/c12-service-half/tests/c12-reports-preflight.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/twin-drift.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/permission-keys.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/drive-c12-services.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/install-resolves.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/install-patcher.test.cjs',
    'backend-patches/default-api/c12-service-half/tests/install-http.test.cjs',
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
    //   c6b patchers  the two patchers that close the five writers C6 left
    //                 `unaudited`, driven end to end over copies of the real
    //                 live bytes. Same contract as C6's, plus: the module they
    //                 install is LOADED from the bytes that land under the
    //                 target and its exports are called, the DidController one
    //                 refuses BOTH the original and the post-C5 bytes naming
    //                 the patcher to run first, and the marker is checked to be
    //                 C6b's rather than C6's - a shared marker on a file both
    //                 patch would make the second a silent no-op.
    'backend-patches/default-api/c6b-governed-writers-final/tests/c6b-patcher-contract.test.cjs',
    //   c6b writers   all five handlers CUT OUT of the patched bytes and
    //                 EXECUTED. Every refusal is paired with the identical
    //                 request with the lock lifted, which asserts the 200 AND
    //                 the write, so a guard that refused everything would fail.
    //                 Covers a colleague's number refused as a caller id, a
    //                 uuid in the body ignored, a release landing between a
    //                 read and a write no longer undone, and the role rule
    //                 twinned against src/lib/role-templates.ts. Re-run against
    //                 a guard with three lines broken, which must fail.
    'backend-patches/default-api/c6b-governed-writers-final/tests/governed-field-guard.test.cjs',
    //   c6b routing   R-2's own finding: removing a person rewrites a
    //                 colleague's closed-hours action, the second home of
    //                 business_hours. The WHOLE chain is run over the live
    //                 bytes (C6b/user, then C7, then this) and the colleague
    //                 loop is cut out and executed. Locked: rewritten AND one
    //                 audit row naming who, whose, which rule and old -> new.
    //                 Unlocked: rewritten, no row. Both halves assert the write,
    //                 because the failure this could introduce is a guard that
    //                 started refusing removals. Re-run with the audit call
    //                 deleted from the patched bytes, which must fail.
    'backend-patches/default-api/c6b-governed-writers-final/tests/person-delete-routing.test.cjs',
    //   c10 access   both c10-voicemail-access patchers through the whole
    //                lifecycle against copies of the real live bytes the
    //                package ships. Its case is the one no per-file check could
    //                see: the LAST target is made foreign, and the WHOLE-TREE
    //                fingerprint must be unchanged. Before RC2 phase 4 the first
    //                two targets were already rewritten under a closing line
    //                reading "nothing was changed by the failing step". The
    //                accepted replica beside it is the control, and one
    //                destroyed backup must refuse the whole rollback.
    'backend-patches/c10-voicemail-access/tests/lifecycle.test.cjs',
    //   c2 tenant    the c2-recordings-scope tenant half, driven from BOTH
    //                accepted bases: 018c9bfc, whose call-list block occurs
    //                twice plain, and c5ed107e, where an office developer put a
    //                self_only clause in front of one of the two on 22 Sep and
    //                the single-shape anchor then matched once where the
    //                patcher wanted two. §4 requires the peer's line back byte
    //                for byte and the two patched outputs one line apart; §5
    //                and §6 make the THIRD and then the SECOND target foreign
    //                and require every other file's md5 to be what it was,
    //                because this patcher used to install three modules and
    //                rewrite two files before reading the third.
    'backend-patches/c2-recordings-scope/tests/lifecycle.test.cjs',
    //   cc-authz     the two default-api patchers and their shared rollback,
    //                against a replica of the dated read of 181. This package
    //                carried NO EXPECTED_MD5 at all, so the two refusals are
    //                the point: a later package's marker reads as ORDERING and
    //                a file that simply moved reads as DRIFT, with the
    //                untampered replica accepted beside them. One destroyed
    //                backup must refuse the WHOLE rollback.
    'backend-patches/contact-center-authz/tests/lifecycle.test.cjs',
    //   crm          both crm-integration-api patchers and both rollbacks
    //                against copies of the dated live bundle. Neither carried
    //                an md5 pin, so the DRIFT refusal and its control are the
    //                point; and the two are documented order-independent, which
    //                §4 turns into a measurement by running BOTH orders and
    //                requiring the same final md5.
    'backend-patches/crm-integration-api/tests/lifecycle.test.cjs',
    //   transfer     person-office-transfer, which RC2 listed as "not in any
    //                chain". It IS a deployable and is now step 9b, last on
    //                userRoute.js. The router is the LAST target, so §4 is the
    //                two-phase case: a refusal on it must leave the helper and
    //                the controller uninstalled.
    'backend-patches/default-api/person-office-transfer/tests/lifecycle.test.cjs',
  ]) {
    run(process.execPath, [join(root, script)]);
  }
  /* Audit defect D-3: this shipped with lane build/company-voicemail-rules and
     was registered by nobody, so it passed and was never run. It transpiles
     src/lib/company-voicemail-rules.ts itself, so it wants the repo root
     rather than the scratch fixture and needs no esbuild bundle. */
  run(process.execPath, [join(root, 'tests/company-voicemail-rules-test.cjs')]);
  /* No patcher may write by default. Audit defect D-1: six did, and one of
     them targets the live default-api bundle when given no arguments. Source
     only - it executes no patcher and touches no host. Run from the repo root
     because it sweeps backend-patches/ rather than a src/lib module. */
  run(process.execPath, [join(root, 'tests/patchers-default-dry-run-test.cjs')]);
  /* The reference platform is never named in code. Audit defect D-4: 49 added
     lines named it, two of them as an exported identifier and a type literal.
     Sweeps src, tests, scripts and backend-patches; docs/ is exempt because
     the audit and the research notes have to be able to say what was compared
     against what. */
  run(process.execPath, [join(root, 'tests/reference-platform-naming-test.cjs')]);
  /* RE-AUDIT R-10. A raw NUL byte in a source file makes plain grep print
     nothing about it, so "the search found no hits" becomes a lie. Two
     resolver twins carried one. Sweeps the same trees and plants a byte of its
     own as the control. */
  run(process.execPath, [join(root, 'tests/no-control-bytes-test.cjs')]);
  /* AUDIT D-A1. Everything a test needs is a file in THIS tree. One suite read
     C10's module out of `origin/build/...`, which every builder's worktree
     could resolve and a single-branch clone could not, so the gate exited 1 on
     the release branch as shipped. Sweeps tests/, scripts/ and
     backend-patches/<pkg>/tests, strips comments with a real scanner rather
     than a regex, and plants each forbidden shape as its own control. */
  run(process.execPath, [join(root, 'tests/tests-are-self-contained-test.cjs')]);
  /* AUDIT D-A2. The same suite pinned an OLDER copy of C10's rules module than
     the one its patcher installs, so the gate proved a module nobody deploys.
     Derives what each patcher installs from the patcher itself, requires two
     patchers installing the same module to install the same bytes, and
     requires every md5 a test PINS to be bytes this tree has or a declared
     exception with the reason. */
  run(process.execPath, [join(root, 'tests/test-module-parity-test.cjs')]);
  /* AUDIT D-A9. The chain proof wrote its whole replica to `/` when mktemp
     failed, and still reported passes. Drives that exact condition with a
     PATH-shadowed failing mktemp and three other bad work directories, with a
     valid one as the control. */
  run(process.execPath, [join(root, 'tests/chain-script-sandbox-test.cjs')]);
  /* AUDIT D-A13. The only harness that proves the C10 retention fail-safe
     against the SHIPPED module was in no gate at all. Its no-server half runs
     everywhere; the MySQL 8.4 half runs where docker does and DECLARES a skip
     (exit 77, counted and printed in the closing summary) where it does not. */
  run(process.execPath, [join(root, 'backend-patches/c10-voicemail-levels/tests/retention_live_schema_test.cjs')]);
  /* RE-AUDIT R-3. One object must not give two answers about the same lock.
     `company-policy.ts` answered `resolve()` from the corrected cascade and
     `freezesOwnValue()` from the deployed one, and the person's own settings
     screen asked the second. Re-measures the divergence itself as its control,
     so the day the two agree this fails loudly rather than passing emptily. */
  run(process.execPath, [join(root, 'tests/policy-one-answer-test.cjs')]);
  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* The route table itself, parsed from src/router/index.tsx. Spawned from the
     repo for the same reason: they read the shipped file, not a bundle. */
  run(process.execPath, [join(root, 'tests/company-sections-test.cjs')]);
  run(process.execPath, [join(root, 'tests/admin-route-guards-test.cjs')]);
  /* The guard rails themselves (S0-6 and S0-8). These read and stub; no patch
     script is executed and no host is contacted. */
  for (const name of ['patch-guard-test.cjs', 'patch-script-defaults-test.cjs', 'deploy-guard-test.cjs']) {
    run(process.execPath, [join(root, 'tests', name)]);
  }
  /* API guard truth: the env mode switch, the narrowed public plan list and the
     route wiring, each as an allowed/denied pair. Compiles the default-api
     source twin itself, so it runs from the repo rather than the fixture. */
  run(process.execPath, [join(root, 'tests/api-guard-truth-test.cjs')]);
  /* Every permission key a router guard asks for must exist in at least one real
     seeded role tree. A key that resolves nowhere can never be granted to anyone
     but the account owner, and locks everyone out the moment enforcement is on. */
  run(process.execPath, [join(root, 'tests/permission-key-shape-test.cjs')]);
  /* The enforcement table in the status document must be the one the measured
     facts render. A line-level grep once recorded the busiest route on the box
     as unable to refuse anyone; the table is generated now, and this proves the
     document has not drifted from live-dist-routes.json. */
  run(process.execPath, [join(root, 'tests/route-guard-table-test.cjs')]);
  /* C7 and C14 against the real default-api source, lifted and run. Both
     carry their own control: C7 runs the pre-fix delete and requires the data
     loss to happen, C14 requires "Billing Admin" to stay accepted. */
  run(process.execPath, [join(root, 'backend-patches/default-api/c7-delete-keeps-routing/tests/c7-delete-keeps-routing-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/default-api/c14-reserved-role-names/tests/c14-reserved-role-names-test.cjs')]);
  /* N4. The website module, the server source and the file the dist patcher
     installs, driven from ONE shared vector file. Two hand-copied lists could
     not see each other drift; this one loads all three sides at once. */
  run(process.execPath, [join(root, 'tests/reserved-role-names-parity-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/default-api/d6-menu-delete-keeps-routing/tests/d6-menu-delete-keeps-routing-test.cjs')]);
  /* D7 is the opposite defect: a delete that cleaned up nothing. Its control
     runs the pre-fix method and requires the dangling reference to survive. */
  run(process.execPath, [join(root, 'backend-patches/default-api/d7-queue-delete-cleanup/tests/d7-queue-delete-cleanup-test.cjs')]);
  /* The C1/C3/C6/PE-5 controls RENDERED, in both states: the server half
     absent, which is today, and present. Same reason as the pricing page —
     every library under these screens passes on its own while the screen still
     shows a control that cannot act. Its runner compiles fresh and spawns from
     the repo, so it is not copied into the scratch fixture. */
  run(process.execPath, [join(root, 'tests/role-model-screens-test.cjs')]);
  /* The C6 vocabulary, read off the editors' source rather than one rendered
     component, so a heading nobody thought to render cannot drift back. */
  run(process.execPath, [join(root, 'tests/c6-label-sweep-test.cjs')]);
  /* D-8. The voicemail writer sweep, and the rule that no file it names may be
     left ungraded. Spawned from the repo because it reads the sweep JSON in
     backend-patches beside it, not a bundle. */
  run(process.execPath, [join(root, 'tests/voicemail-writers-test.cjs')]);
  /* D-1 and D-8. Both read files beside themselves (the dist patcher, the real
     live bytes, the source patch), so they run from the repo, not the fixture. */
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/settings-privilege-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/monitor-scope-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/capability-contract-test.cjs')]);
  run(process.execPath, [join(root, 'backend-patches/c1-settings-privilege/tests/contract-app-test.cjs')]);
  /* D-8. The dist patchers, exercised against local copies of the real live
     bytes: dry-run, apply, re-apply, two-phase rollback, foreign tree, then
     every module loaded inside a replica of the live tree. It also runs the
     five behavioural harnesses, each against the REAL patched bytes:
     verify-patched-behaviour.cjs, verify-esl-monitor-reach.cjs,
     verify-hangup-tenant.cjs - who may end whose call - verify-callctl-tenant.cjs
     - who may move, merge, park or transfer it - and verify-transcript-tenant.cjs
     - who may record or transcribe it, whose contact centre a queue reload
     touches, and what socket-api's internal HTTP routes really check. Each
     asserts on the COMMANDS ISSUED, with an allowed control beside every
     refusal and mutants that must be caught. */
  run('bash', [join(root, 'backend-patches/c1-guard-dist/exercise/run-lifecycle.sh')]);
  run('bash', [join(root, 'backend-patches/c1-guard-dist/exercise/run-after-d1.sh')]);
  /* N-5/N-6. migrate.cjs must claim only what holds on loopback, and a dry run
     must leave no per-user fingerprint file in the caller's directory. Drives
     the real write path with a fake mysql first on PATH, so it needs no
     database, and proves it can fail against a deliberately broken copy. */
  run(process.execPath, [join(root, 'tests/migrate-out-dir-test.cjs')]);
  /* N-1. D-1's provenance and the admin-scope route's rules had no deployment
     path at all. Applies the real apply-*.sh to copies of the real live bytes,
     drives the patched helper, and lifts the real setScope out of the patched
     service. MCM_N1_MUTANT=1 leaves the two edits off and must fail. */
  run(process.execPath, [join(root, 'tests/admin-scope-provenance-test.cjs')]);
  /* The call-report routes carried no permission key while the management
     routes beside them did. Drives the REAL PermissionGuard from the live
     bytes; MCM_RPT_MUTANT=1 leaves the edit off and must fail. */
  run(process.execPath, [join(root, 'tests/report-permission-test.cjs')]);
  /* The browser resolver and the SWITCH resolver, over ONE JSON fixture, in one
     process. Each language already has a suite that passes against its own idea
     of the truth table, which is exactly how two implementations drift: neither
     fails when they disagree with each other. This spawns python3 to run the
     real lifted `resolve_policy_node` and compares it row by row. */
  run(process.execPath, [join(root, 'tests/switch-resolver-parity-test.cjs')]);
  /* The closed-hours controls RENDERED, not just the rule under them. D2 was a
     P0 because the library was right and two screens were wrong: each editor
     decided for itself which control to show, and two hid the working one. A
     library test cannot see which controls a component tree puts on the page. */
  run(process.execPath, [join(root, 'tests/closed-hours-controls-test.cjs')]);
  /* 375px. Reads the real markup, and RENDERS the locked control under jsdom at
     a phone viewport when jsdom is reachable. jsdom is not in package.json and
     node_modules is a read-only symlink, so the render half announces itself as
     skipped rather than passing silently; set JSDOM_PATH to run it. */
  run(process.execPath, [join(root, 'tests/narrow-viewport-test.cjs')]);
  /* PE-7-a. The Roles screens may not claim more enforcement than was measured
     on 181. Run from the repo root because it reads the route census fixture
     and compiles the module itself. */
  run(process.execPath, [join(root, 'tests/server-enforcement-truth-test.cjs')]);
  /* PE-4-a. Every backend-patches/... path named in src/ must be a real
     directory. Four were not, and they sat on the honesty flags. */
  run(process.execPath, [join(root, 'tests/backend-patch-paths-test.cjs')]);
  /* A source bundle may not lag its src/ twin. Backend work ships twice - a
     git bundle the developer applies and a twin later lanes edit - and eleven
     pairs had already parted company. Carries a dated KNOWN_DRIFT list that
     fails the moment a pair is fixed and the line is not removed. */
  run(process.execPath, [join(root, 'tests/bundle-twin-drift-test.cjs')]);
  /* C1 was built, library-tested and unreachable. Reads the router the way the
     browser does, then sweeps every page module for one nobody can open. */
  run(process.execPath, [join(root, 'tests/page-reachability-test.cjs')]);
  /* The one refused restore that has an answer, and the three that do not.
     Run from the repo because it checks its own fixtures against the real
     C12RestoreService.js beside it. */
  run(process.execPath, [join(root, 'tests/restore-offer-test.cjs')]);
  /* MA-3-a. The Video menu row and the Video route must answer the same
     question. Run from the root because it drives the real adminSettingArr. */
  run(process.execPath, [join(root, 'tests/feature-gate-test.cjs')]);
  /* src/lib/c12-api.ts: the probe's status map, and the envelope every C12
     screen reads its answer out of. Spawned rather than bundled because it
     needs @/services/api aliased to a stub. It found the shipped readers
     unwrapping one level too few, which returned undefined for every field
     with no error anywhere. */
  run(process.execPath, [join(root, 'tests/c12-api-test.cjs')]);
  /* D1 of the C12 audit: two packages shipped two DIFFERENT copies of
     20260921100000-c12-extension-pool.js and the deploy order named the broken
     one. This asserts exactly one package defines each C12 migration, and
     rehearses the surviving index over 181's data shape with the old plain
     index as the mutant. A model of MySQL, not MySQL, and it says so. */
  run(process.execPath, [join(root, 'tests/c12-migration-index-test.cjs')]);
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
  /* S-3/C2. The three halves of the monitoring chain meet on ONE field, checked
     by applying all of them to copies of the real live bytes. The switch half's
     own allowed/denied pairs run inside run-lifecycle.sh above. */
  run('bash', [join(root, 'backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh')]);
  /* The summary says out loud how many suites did NOT run, and which. A skip
     that only ever appears mid-scroll is a skip nobody reads. */
  if (skipped.length > 0) {
    console.log(`\n!!! ${skipped.length} SUITE(S) SKIPPED — NOT RUN, NOT PASSED:`);
    for (const name of skipped) console.log(`    SKIPPED  ${name}`);
    console.log('    Each printed its own GATE SKIP line above with the reason.\n');
  } else {
    console.log('\nsuites skipped: 0');
  }
  console.log(`Core regression gate passed against freshly compiled source. (skipped: ${skipped.length})`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
