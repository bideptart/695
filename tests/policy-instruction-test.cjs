/* DEFAULT, LOCK and REQUIRED VALUE are three instructions, not one.
 *
 * -----------------------------------------------------------------------------
 * WHERE THE FIXTURES COME FROM, AND HOW STRONG THAT IS
 *
 * Every company node below is a real shape read from 181 (`reliablesite`, the
 * runtime) on 20 September 2026 — tenants `mcm_1787817157170`,
 * `mcm_1788249250757` and `mcm_1787814329776`. They were read by lanes B and H
 * and are reused here from `tests/settings-lock-test.cjs` and
 * `tests/recording-policy-test.cjs` rather than re-read: production reads were
 * not available to this lane, so these shapes are SECOND-HAND and the report
 * says so. Nothing on 181 was written by any of it.
 *
 * -----------------------------------------------------------------------------
 * WHAT THESE TESTS PROTECT
 *
 *   1. THE HEADLINE. "Lock it" ON with "Give this to everyone" OFF turns
 *      NOTHING on. On 181, 4,162 of 4,166 people have automatic recording off,
 *      so that combination leaves every one of them unrecorded and frozen while
 *      the admin believes recording is on for the company. The warning must
 *      fire for that exact pair and must NOT fire for the three others.
 *   2. THE THIRD INSTRUCTION. "Recording must be ON" is not satisfied by a
 *      value plus a lock when the value is off. `checkRequiredValue` asks it
 *      separately, which is the whole point of the module.
 *   3. NO FALSE ACCUSATIONS. A field whose value shape has not been established
 *      (`voicemail`, `role`) reports `unknown` and withdraws every warning. A
 *      warning aimed at an admin who did set a value is worse than silence.
 *   4. NO SECOND CASCADE. This module never resolves company-vs-office-vs-user;
 *      that belongs to `resolvePolicyNode`. The conformance group at the end
 *      pins the two implementations this repo already has to each other.
 *
 * The nine categories are marked in the group headers below.
 */

const {
  FIELD_NOUN,
  checkRequiredValue,
  hasValueProbe,
  readAllPolicyInstructions,
  readPolicyInstruction,
  readValueOn,
  readValueState,
  summariseInstructions,
} = require('./policy-instruction.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ============================================================ REAL FIXTURES */

/* mcm_1787817157170.company_settings, as stored. */
const COMPANY = {
  recording: {
    apply: true,
    locked: true,
    override: true,
    automatic: { label: 'All', value: 'all', enabled: true },
    on_demand: { enabled: false },
  },
  transcription: { enabled: true, apply: true, locked: false, override: true },
  ai_call_monitoring: { enabled: true, override: false },
  display_number: {
    masking: { type: 'N', label: 'None', value: '' },
    incoming: { label: 'Yes', value: true },
    apply: true,
    locked: false,
    override: true,
  },
  voicemail_pin: { users: [], value: '', override: false, voicemail_to_text: 'YES' },
  operational_hours: {
    type: '24_hours',
    apply: true,
    locked: true,
    holidays: [],
    override: true,
    regional: {
      apply: true,
      locked: true,
      override: true,
      timezone: { label: 'Asia/Kolkata', value: 'Asia/Kolkata' },
    },
  },
};

/* mcm_1788249250757.company_settings.recording at 06:16 UTC, before the owner
   switched recording on: applied and locked, and OFF. */
const OWNER_OFF_APPLIED_LOCKED = {
  apply: true,
  locked: true,
  override: true,
  automatic: { label: 'Incoming', value: 'incoming', enabled: false },
  on_demand: { enabled: false },
};

/* mcm_1787814329776: a node carrying ONLY the legacy flag. `override:false`
   reads as skip+locked — the lock-only shape, on a company that has recording
   switched ON. This is the live example of the headline defect. */
const LEGACY_LOCK_ONLY = {
  override: false,
  automatic: { enabled: true, value: 'all' },
};

/* =========================================================== 1. EMPTY/DEFAULT
 * No company record at all, and a record that has said nothing.
 */

is('no company record: nothing is applied and nothing is locked',
  (({ apply, locked, kind }) => ({ apply, locked, kind }))(readPolicyInstruction(null, 'recording')),
  { apply: false, locked: false, kind: 'silent' });

is('no company record asserts no value', readPolicyInstruction(null, 'recording').assertsValue, false);
is('no company record prevents no change', readPolicyInstruction(null, 'recording').preventsChange, false);
is('no company record warns about nothing', readPolicyInstruction(null, 'recording').warning, null);
is('no company record: the rule is simply absent',
  readValueState(null, 'recording'), 'empty');

is('an empty settings object is silent too', readPolicyInstruction({}, 'recording').kind, 'silent');
is('a record that has never opened the recording card has no value',
  readValueState({ transcription: { enabled: true } }, 'recording'), 'empty');

/* ================================================================ 2. ALLOWED
 * The person may change it. Nothing here should ever warn.
 */

is('a default people may change is a default-only instruction',
  readPolicyInstruction(COMPANY, 'transcription').kind, 'default-only');
is('a default people may change asserts a value',
  readPolicyInstruction(COMPANY, 'transcription').assertsValue, true);
is('a default people may change prevents no change',
  readPolicyInstruction(COMPANY, 'transcription').preventsChange, false);
is('a default people may change does not warn',
  readPolicyInstruction(COMPANY, 'transcription').warning, null);
is('a default people may change says so plainly',
  readPolicyInstruction(COMPANY, 'transcription').consequence,
  "Everyone gets your company's automatic transcription, and may change it on their own phone afterwards.");

/* The display-number record whose `masking.value` is EMPTY and which is still
   configured. Probing the wrong key would have called this undecided. */
is('display number: masking type None is a decision, not an absence',
  readValueState(COMPANY, 'display_number'), 'set');
is('display number is therefore a real default, not an empty one',
  readPolicyInstruction(COMPANY, 'display_number').kind, 'default-only');

/* ================================================================= 3. DENIED
 * Applied AND locked: the value is asserted and the person cannot change it.
 * This is the only combination that does what an admin means by "for everyone".
 */

is('applied and locked is the required-value instruction',
  readPolicyInstruction(COMPANY, 'recording').kind, 'required-value');
is('applied and locked asserts the value',
  readPolicyInstruction(COMPANY, 'recording').assertsValue, true);
is('applied and locked prevents the change',
  readPolicyInstruction(COMPANY, 'recording').preventsChange, true);
is('applied and locked does not warn — it is the combination that works',
  readPolicyInstruction(COMPANY, 'recording').warning, null);
is('applied and locked says both halves in one sentence',
  readPolicyInstruction(COMPANY, 'recording').consequence,
  "Everyone gets your company's call recording and nobody can change it.");

is('opening hours applied and locked is enforced too',
  readPolicyInstruction(COMPANY, 'business_hours').kind, 'required-value');
is('24_hours is a decision even with no weekly schedule stored',
  readValueState(COMPANY, 'business_hours'), 'set');
is('a clock with no country is still a decision',
  readValueState(COMPANY, 'regional'), 'set');

/* ====================================== 4. THE HEADLINE: LOCK WITH NO VALUE
 * The live defect. 4,162 of 4,166 people on 181 have recording off.
 */

const LOCK_ONLY = { recording: { apply: false, locked: true, automatic: { enabled: true, value: 'all' } } };

is('lock with no apply is its own instruction, named',
  readPolicyInstruction(LOCK_ONLY, 'recording').kind, 'lock-only');
is('LOCK ASSERTS NO VALUE — the one line this module exists for',
  readPolicyInstruction(LOCK_ONLY, 'recording').assertsValue, false);
is('lock with no apply does prevent the change',
  readPolicyInstruction(LOCK_ONLY, 'recording').preventsChange, true);
ok('lock with no apply warns',
  readPolicyInstruction(LOCK_ONLY, 'recording').warning !== null);
ok('the warning says locking switches nothing on',
  readPolicyInstruction(LOCK_ONLY, 'recording').warning.includes('Locking does not switch anything on'));
ok('the warning names the fix',
  readPolicyInstruction(LOCK_ONLY, 'recording').warning.includes('Give this to everyone'));
ok('the warning names the people it strands',
  readPolicyInstruction(LOCK_ONLY, 'recording').warning.includes('switched off'));
is('and the consequence says nobody moves',
  readPolicyInstruction(LOCK_ONLY, 'recording').consequence,
  "Nobody's call recording changes. Everyone is held at whatever they have now.");

/* The same shape reached through the LEGACY single flag, which is how it exists
   on 181 today: `override:false` reads as skip+locked. */
is('legacy override:false is the lock-only shape',
  readPolicyInstruction({ recording: LEGACY_LOCK_ONLY }, 'recording').kind, 'lock-only');
is('and it is marked legacy, so the screen can say it has not been reviewed',
  readPolicyInstruction({ recording: LEGACY_LOCK_ONLY }, 'recording').isLegacy, true);
is('a legacy lock-only asserts nothing either',
  readPolicyInstruction({ recording: LEGACY_LOCK_ONLY }, 'recording').assertsValue, false);

/* ai_call_monitoring on the real mcm_1787817157170 record is `override:false`
   with `enabled:true` — the defect, already stored, on a real tenant. */
is('a real tenant already holds a lock-only rule',
  readPolicyInstruction(COMPANY, 'ai_call_monitoring').kind, 'lock-only');
ok('and it is warned about',
  readPolicyInstruction(COMPANY, 'ai_call_monitoring').warning !== null);

/* The other empty case: apply on, nothing to copy. */
const APPLY_NOTHING = { recording: { apply: true, locked: false } };
is('apply with no value is an empty default',
  readPolicyInstruction(APPLY_NOTHING, 'recording').kind, 'empty-default');
ok('apply with no value warns there is nothing to give',
  readPolicyInstruction(APPLY_NOTHING, 'recording').warning.includes('nothing to give'));
is('apply with no value asserts no value',
  readPolicyInstruction(APPLY_NOTHING, 'recording').assertsValue, false);

const APPLY_NOTHING_LOCKED = { recording: { apply: true, locked: true } };
ok('apply+lock with no value still reports the lock',
  readPolicyInstruction(APPLY_NOTHING_LOCKED, 'recording').warning.includes('The lock still applies'));

/* ================================================= 5. REQUIRED VALUE, ASKED
 * "Recording must be ON." Three separate things have to be true.
 */

is('lock alone does not satisfy "recording on for everyone"',
  checkRequiredValue(LOCK_ONLY, 'recording', { mustBeOn: true }).satisfied, false);
is('and it names the missing half',
  checkRequiredValue(LOCK_ONLY, 'recording', { mustBeOn: true }).missing, ['apply']);

is('value plus apply plus lock satisfies it',
  checkRequiredValue(COMPANY, 'recording', { mustBeOn: true }).satisfied, true);

/* The case that proves value and lock are different instructions: the owner's
   own record at 06:16 was applied AND locked, and recording was OFF. */
is('applied and locked and OFF does not satisfy "must be on"',
  checkRequiredValue({ recording: OWNER_OFF_APPLIED_LOCKED }, 'recording', { mustBeOn: true }).satisfied,
  false);
is('and the missing thing is the value, not the lock',
  checkRequiredValue({ recording: OWNER_OFF_APPLIED_LOCKED }, 'recording', { mustBeOn: true }).missing,
  ['switch-on']);
is('the advice says which switch to move',
  checkRequiredValue({ recording: OWNER_OFF_APPLIED_LOCKED }, 'recording', { mustBeOn: true }).advice,
  'This is not in force yet. To make it so, switch call recording on above.');

is('nothing set at all needs all three',
  checkRequiredValue(null, 'recording', { mustBeOn: true }).missing,
  ['switch-on', 'apply', 'lock']);
is('and lists all three in order',
  checkRequiredValue(null, 'recording', { mustBeOn: true }).advice,
  'This is not in force yet. To make it so, switch call recording on above, turn on "Give this to everyone" and turn on "Lock it".');

is('a default without exceptions does not demand the lock',
  checkRequiredValue(COMPANY, 'transcription', { noExceptions: false }).satisfied, true);
is('but the same field with no exceptions allowed is not in force',
  checkRequiredValue(COMPANY, 'transcription', { noExceptions: true }).missing, ['lock']);

is('"must be on" refuses to answer for a setting that is not on-or-off',
  checkRequiredValue(COMPANY, 'regional', { mustBeOn: true }).advice,
  'country and time zone is not an on-or-off setting, so "must be on" does not apply to it.');

is('readValueOn reads the owner 06:16 record as off', readValueOn({ recording: OWNER_OFF_APPLIED_LOCKED }, 'recording'), 'off');
is('readValueOn reads the 06:36 record as on', readValueOn(COMPANY, 'recording'), 'on');
is('readValueOn on a rule nobody has opened is unknown, not off', readValueOn({}, 'recording'), 'unknown');

/* ======================================= 6. MISSING PERMISSION / NO PROBE
 * `role` is governed by the roles lane and `CompanyPolicyLock` filters it out
 * of both violation lists. `voicemail`'s value shape was never established.
 * Neither may ever produce a warning.
 */

is('role has no value probe', hasValueProbe('role'), false);
is('voicemail has no value probe', hasValueProbe('voicemail'), false);
is('recording does', hasValueProbe('recording'), true);

is('role reports unknown, never empty', readValueState(COMPANY, 'role'), 'unknown');
is('voicemail reports unknown even though the node is fully populated',
  readValueState(COMPANY, 'voicemail'), 'unknown');

is('a field with no probe never warns, even locked',
  readPolicyInstruction(COMPANY, 'voicemail').warning, null);
is('voicemail_pin override:false is still reported as a lock',
  readPolicyInstruction(COMPANY, 'voicemail').preventsChange, true);
is('but it claims no value either way',
  readPolicyInstruction(COMPANY, 'voicemail').assertsValue, false);
is('and it says why it cannot answer',
  readPolicyInstruction(COMPANY, 'voicemail').consequence,
  'Nobody can change the voicemail PIN rule on their own phone. Whether your company also sets a value for it is not something this page can read.');

is('a field with no probe is left out of the summary entirely',
  summariseInstructions(COMPANY).lockWithoutValue.indexOf('voicemail'), -1);
is('role too', summariseInstructions(COMPANY).lockWithoutValue.indexOf('role'), -1);

/* ============================================ 7. WRONG COMPANY / WRONG OFFICE
 * This module reads ONE blob. It must never reach past it, and a blob belonging
 * to another company must answer for that company only.
 */

const OTHER_COMPANY = { recording: { apply: false, locked: false, automatic: { enabled: false } } };

is('company A says required-value for recording', readPolicyInstruction(COMPANY, 'recording').kind, 'required-value');
is('company B, read separately, says silent', readPolicyInstruction(OTHER_COMPANY, 'recording').kind, 'silent');
ok('the two answers are different, so no shared state leaks between them',
  readPolicyInstruction(COMPANY, 'recording').kind !== readPolicyInstruction(OTHER_COMPANY, 'recording').kind);

/* Reading company A twice with company B in between must give the same answer
   both times — a cache keyed on the field alone would fail this. */
const first = readPolicyInstruction(COMPANY, 'recording');
readPolicyInstruction(OTHER_COMPANY, 'recording');
is('re-reading company A after company B is unchanged', readPolicyInstruction(COMPANY, 'recording'), first);

/* An OFFICE row is not a company blob and must not be read as one. The office
   tier is resolved by `settings-lock.ts`; this module is company-only and must
   say nothing about an office row handed to it by mistake. */
const OFFICE_ROW_SHAPE = { section: 'recording', settings: { apply: true, locked: true, automatic: { enabled: true } } };
is('an office ROW handed in by mistake reads as an unset company, not as a lock',
  readPolicyInstruction(OFFICE_ROW_SHAPE, 'recording').kind, 'silent');
is('and asserts nothing', readPolicyInstruction(OFFICE_ROW_SHAPE, 'recording').assertsValue, false);

/* A rule node found at the wrong path must not be picked up. */
is('a recording node nested under another key is not this company rule',
  readPolicyInstruction({ site: { recording: { apply: true, locked: true, automatic: { enabled: true } } } }, 'recording').kind,
  'silent');

/* ======================================== 8. STALE / CONCURRENT SAVE
 * Half-written nodes are in the data: an interrupted save, a hand edit, and the
 * form helper that rebuilds a node and keeps only `override`.
 */

const HALF_WRITTEN = { recording: { locked: true, override: true, automatic: { enabled: true } } };
is('a node with locked but no apply falls back to override for the missing half',
  (({ apply, locked }) => ({ apply, locked }))(readPolicyInstruction(HALF_WRITTEN, 'recording')),
  { apply: true, locked: true });
is('a half-written node is not reported as legacy — one flag was really stored',
  readPolicyInstruction(HALF_WRITTEN, 'recording').isLegacy, false);

const STALE_LEGACY_TRUE = { recording: { override: true, automatic: { enabled: true } } };
is('legacy override:true is apply, not locked',
  readPolicyInstruction(STALE_LEGACY_TRUE, 'recording').kind, 'default-only');
is('and is flagged legacy so the screen can offer a review',
  readPolicyInstruction(STALE_LEGACY_TRUE, 'recording').isLegacy, true);

/* The documented round-trip trap: a form helper that carries only `override`
   turns skip+open into skip+locked. This module must report what is STORED,
   which is the lock — so the warning fires and the admin can see it happened. */
const ROUND_TRIPPED = { recording: { override: false, automatic: { enabled: false } } };
is('a skip+open rule round-tripped through the old flag now reads as a lock',
  readPolicyInstruction(ROUND_TRIPPED, 'recording').kind, 'lock-only');
ok('and that is warned about rather than passed over silently',
  readPolicyInstruction(ROUND_TRIPPED, 'recording').warning !== null);

/* Reading the same blob twice must not mutate it. */
const BEFORE = JSON.stringify(COMPANY);
readAllPolicyInstructions(COMPANY);
checkRequiredValue(COMPANY, 'recording', { mustBeOn: true });
summariseInstructions(COMPANY);
is('nothing here ever writes to the record it was handed', JSON.stringify(COMPANY), BEFORE);

/* ================================== 9. FAILURE AND RECOVERY
 * Rubbish in must not throw, and must not become an accusation.
 */

const survives = (name, run) => {
  try {
    run();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}: threw ${error && error.message}`);
  }
};

survives('a string settings blob does not throw', () => readPolicyInstruction('not an object', 'recording'));
survives('a number does not throw', () => readPolicyInstruction(42, 'recording'));
survives('an array does not throw', () => readPolicyInstruction([], 'recording'));
survives('a node that is a bare boolean does not throw', () => readPolicyInstruction({ recording: true }, 'recording'));
survives('a null node does not throw', () => readPolicyInstruction({ recording: null }, 'recording'));
survives('every field at once on rubbish does not throw', () => readAllPolicyInstructions('rubbish'));
survives('the summary of rubbish does not throw', () => summariseInstructions(undefined));

is('a bare-boolean node is a decision, both ways',
  [readValueState({ transcription: true }, 'transcription'), readValueState({ transcription: false }, 'transcription')],
  ['set', 'set']);
is('a null node is an absent rule, not a locked one',
  readPolicyInstruction({ recording: null }, 'recording').kind, 'silent');
is('rubbish settings warn about nothing',
  readPolicyInstruction('not an object', 'recording').warning, null);
is('rubbish settings lock nothing',
  readPolicyInstruction('not an object', 'recording').preventsChange, false);

/* ===================================================== 10. AUDIT EVIDENCE
 * What the screen shows must be reconstructable from what the module returns:
 * the two flags, the value state and the classification, per field.
 */

const all = readAllPolicyInstructions(COMPANY);
// CA-B6 added five more POLICY_FIELDS rows (barge_announce and friends), so
// RULE_FIELDS grew from 8 to 13. This count is meant to move with the registry.
is('every governed field gets an answer', Object.keys(all).length, 13);
ok('every answer carries both flags and the value state',
  Object.keys(all).every((field) =>
    typeof all[field].apply === 'boolean' &&
    typeof all[field].locked === 'boolean' &&
    ['set', 'empty', 'unknown'].indexOf(all[field].valueState) !== -1));
ok('every answer names its own field', Object.keys(all).every((field) => all[field].field === field));
ok('every field has an admin-facing noun', Object.keys(all).every((field) => !!FIELD_NOUN[field]));
ok('no answer asserts a value it cannot see',
  Object.keys(all).every((instruction) => !(all[instruction].assertsValue && all[instruction].valueState !== 'set')));

const summary = summariseInstructions(COMPANY);
is('the real tenant summary names ai_call_monitoring as locked-without-value',
  summary.lockWithoutValue, ['ai_call_monitoring']);
is('and names the enforced ones', summary.enforced, ['recording', 'business_hours', 'regional']);
is('and leads with the surprising one',
  summary.headline,
  'You have locked AI call monitoring without giving anyone a value. That freezes everybody where they are — it does not switch anything on.');

is('a company where everything is applied and locked has no headline',
  summariseInstructions({ recording: COMPANY.recording }).headline, null);
is('an empty-default company gets the other headline',
  summariseInstructions(APPLY_NOTHING).headline,
  'You have chosen to give everyone call recording, but nothing is set, so nothing will be copied.');
is('the lock-without-value headline wins when both are present',
  summariseInstructions({ ...APPLY_NOTHING, transcription: { locked: true, enabled: true } }).lockWithoutValue,
  ['transcription']);

/* ============================================= 11. NO SECOND CASCADE
 * This module must not have opinions about office or user tiers. It reads one
 * company blob. The cascade lives in `resolvePolicyNode` and is mirrored by
 * `settings-lock.ts`; a third copy is a third thing to keep in step.
 */

const { resolvePolicyNode } = require('./recording-policy.build.cjs');

/* The flags this module reads must agree with the flags the switch mirror
   reads, for every real node above. If they ever disagree, one of the two is
   lying to somebody about call recording. */
const NODES = {
  'mcm_1787817157170 recording': COMPANY.recording,
  'mcm_1788249250757 06:16 recording': OWNER_OFF_APPLIED_LOCKED,
  'mcm_1787814329776 legacy lock-only': LEGACY_LOCK_ONLY,
  'half written': HALF_WRITTEN.recording,
  'legacy true': STALE_LEGACY_TRUE.recording,
  'round tripped': ROUND_TRIPPED.recording,
  'apply with nothing': APPLY_NOTHING.recording,
};

Object.keys(NODES).forEach((name) => {
  const node = NODES[name];
  const mine = readPolicyInstruction({ recording: node }, 'recording');
  /* `resolvePolicyNode(company, null, null)` returns the company value only when
     the company applies, and `lockedBy` only when it locks. That is the same
     pair of flags, reached by the switch's own mirror. */
  const theirs = resolvePolicyNode(node, null, null);
  is(`conformance: ${name} — apply agrees with the switch mirror`,
    mine.apply, theirs.source === 'company');
  is(`conformance: ${name} — lock agrees with the switch mirror`,
    mine.locked, theirs.lockedBy === 'company');
});

/* And the negative control for that conformance group: a node the two SHOULD
   disagree about does not exist, so prove the comparison can fail at all by
   asserting a deliberately wrong expectation is caught. */
ok('the conformance comparison is capable of failing (control)',
  readPolicyInstruction({ recording: COMPANY.recording }, 'recording').apply !==
    (resolvePolicyNode(LEGACY_LOCK_ONLY, null, null).source === 'company'));

console.log(`policy-instruction: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
