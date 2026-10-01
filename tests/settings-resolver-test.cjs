/* DEFAULT, LOCK and REQUIRED VALUE, on one named feature, three results.
 *
 * C5's own test, written the way the specification words it (§3.2, and item C5
 * in Part 3): pick ONE named feature, run three tests, get three DIFFERENT
 * results.
 *
 *   1. value, no lock   -> the person overrides it
 *   2. lock with value  -> the person cannot
 *   3. lock, NO value   -> each person is frozen where they already are, and
 *                          two people holding different values stay different
 *
 * The named feature is CALL RECORDING, because it is the one with a real
 * consequence: on 181 on 20 September 2026, 4,162 of 4,166 people had automatic
 * recording switched OFF. An admin who sets only the lock records none of them,
 * permanently, while every screen says "Locked". Group 3 below is that case,
 * asserted rather than described.
 *
 * The table is then repeated for VOICEMAIL-TO-EMAIL, to show the same three
 * instructions hold for a feature with a different value shape.
 *
 * Every company/office/person shape here is one read off 181 (read-only) on
 * 20-21 September 2026: company nodes from `mcm_1787817157170.company_settings`,
 * person records from `mycountrymobile_db.users`, office rows built to the
 * `site_policy_sections` contract in the deployed `policyRegistry.js`.
 *
 * THE OFFICE LEVEL IS FIXTURE-ONLY, AND SAYS SO. `site_policy_sections` held 0
 * rows across all 82 tenants, so nothing below about an office has been
 * exercised against a real saved policy. C4 is what changes that.
 */

const {
  describeLock,
  lockAccessibleNote,
  resolveSetting,
  sourceTag,
} = require('./settings-resolver.build.cjs');

const {
  FEATURE_KEYS,
  featureFor,
  featureTableDrift,
  isLockable,
  levelMaySet,
  personColumnsFor,
  featuresInColumn,
  REGISTRY_VERSION,
  LEVELS,
} = require('./settings-features.build.cjs');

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

/* ==================================================== REAL RECORDING SHAPES */

/* The company recording node, shape read from 181, tenant mcm_1788249250757.
   `apply` and `locked` are the two flags; `automatic.enabled` is the value. */
const companyRecording = (automaticOn, { apply, locked }) => ({
  recording: {
    apply,
    locked,
    override: apply,
    automatic: { label: automaticOn ? 'All calls' : 'Off', value: 'all', enabled: automaticOn },
    on_demand: { enabled: false },
  },
});

/* A company that has set the two FLAGS and no value at all — the lock-only
   record. `automatic` is absent, exactly as it is on a company that has never
   opened the recording card. */
const companyFlagsOnly = ({ apply, locked }) => ({
  recording: { apply, locked, override: apply },
});

const personRecording = (automaticOn) => ({
  recording: {
    automatic: { label: automaticOn ? 'All calls' : 'Off', value: 'all', enabled: automaticOn },
    on_demand: { enabled: false },
  },
});

const recordingOn = (resolved) =>
  resolved.value && resolved.value.automatic ? resolved.value.automatic.enabled === true : null;

/* ============================================ 1 · A VALUE WITH NO LOCK */

const t1Company = companyRecording(true, { apply: true, locked: false });

const t1NoChoice = resolveSetting({ key: 'recording', company: t1Company, person: null });
is('1 · with no choice of their own, the company value is in force', recordingOn(t1NoChoice), true);
is('1 · and the screen can say where it came from', t1NoChoice.source, 'company');
is('1 · which is what the tag says', sourceTag(t1NoChoice), 'From company default');
ok('1 · and they may change it', t1NoChoice.editable === true && t1NoChoice.locked === false);
is('1 · nobody locked it, so there is nobody to name', t1NoChoice.lockedBy, null);
is('1 · and the note is the tag, not a lock sentence', lockAccessibleNote(t1NoChoice), 'From company default');

const t1Overridden = resolveSetting({
  key: 'recording',
  company: t1Company,
  person: personRecording(false),
});
is('1 · THE RESULT: a person CAN override a value with no lock', recordingOn(t1Overridden), false);
is('1 · and the screen says it is theirs', t1Overridden.source, 'person');
is('1 · which is what the tag says', sourceTag(t1Overridden), 'Set by you');
ok('1 · still editable', t1Overridden.editable === true);

/* ============================================ 2 · A LOCK WITH A VALUE */

const t2Company = companyRecording(true, { apply: true, locked: true });

const t2 = resolveSetting({
  key: 'recording',
  company: t2Company,
  person: personRecording(false),
  companyLockAuthor: { name: 'Priya Nair', when: '2026-09-18T10:22:00.000Z' },
});
is('2 · THE RESULT: the company value wins, not the person\'s', recordingOn(t2), true);
ok('2 · and the person cannot change it', t2.locked === true && t2.editable === false);
is('2 · the screen knows which level did it', t2.lockedAt, 'company');
is('2 · and who', t2.lockedBy.name, 'Priya Nair');
ok('2 · the sentence names them and the date',
  describeLock(t2) === 'Set by your company, so you cannot change it here. Last changed by Priya Nair on 18 September 2026.');
ok('2 · it is NOT a bare "Locked"', describeLock(t2).length > 'Locked'.length + 20);
/* Journey 04. The sentence said who locked it and when, and never said the
   person cannot change it here - the one thing they opened the control to
   find out. A locked control that does not say why is an honesty regression. */
ok('2 · and it says WHY the control is greyed out', describeLock(t2).includes('you cannot change it here'));
is('2 · this is not the freeze case: their value was replaced', t2.freezesOwnValue, false);

/* An OFFICE lock with a value, same shape. FIXTURE-ONLY: no office on the
   platform has ever saved a policy row. */
const t2Office = resolveSetting({
  key: 'recording',
  company: null,
  office: { recording: { apply: true, locked: true, automatic: { value: 'all', enabled: true } } },
  person: personRecording(false),
  officeLockAuthor: { name: 'Sam Doyle', when: '2026-09-19T08:00:00.000Z' },
});
is('2 · an office lock wins over the person too', recordingOn(t2Office), true);
is('2 · and is attributed to the office, not the company', t2Office.lockedAt, 'office');
ok('2 · named with the office, so they ask the right administrator',
  describeLock(t2Office, 'Delhi') === 'Set by Delhi, so you cannot change it here. Last changed by Sam Doyle on 19 September 2026.');
/* CONTROL: with no office name we must not invent one, and the sentence must
   still carry the reason. */
ok('2 · an unnamed office still says who and why',
  describeLock(t2Office) === 'Set by your office, so you cannot change it here. Last changed by Sam Doyle on 19 September 2026.');
is('2 · the tag names the office', sourceTag(t2Office, 'Delhi'), 'From Delhi');

/* A company lock outranks an office one — the deployed precedence, not a
   preference. */
const t2Both = resolveSetting({
  key: 'recording',
  company: companyRecording(false, { apply: true, locked: true }),
  office: { recording: { apply: true, locked: true, automatic: { value: 'all', enabled: true } } },
  person: personRecording(true),
});
is('2 · a company lock outranks an office lock', t2Both.lockedAt, 'company');
is('2 · and carries the company value', recordingOn(t2Both), false);

/* ============================== 3 · A LOCK WITH NO VALUE — THE SURPRISE */

const t3Company = companyFlagsOnly({ apply: false, locked: true });

const alex = resolveSetting({ key: 'recording', company: t3Company, person: personRecording(true) });
const briony = resolveSetting({ key: 'recording', company: t3Company, person: personRecording(false) });
const newStarter = resolveSetting({ key: 'recording', company: t3Company, person: null });

ok('3 · both people are locked', alex.locked === true && briony.locked === true);
is('3 · THE RESULT: Alex keeps recording ON', recordingOn(alex), true);
is('3 · and Briony keeps recording OFF', recordingOn(briony), false);
ok('3 · TWO PEOPLE HOLDING DIFFERENT VALUES STAY DIFFERENT',
  recordingOn(alex) !== recordingOn(briony));
ok('3 · each is frozen on their own value, and the resolver says so',
  alex.freezesOwnValue === true && briony.freezesOwnValue === true);
is('3 · so the source is still the person, not the company', alex.source, 'person');
ok('3 · and the sentence says their own setting is what runs',
  describeLock(alex).includes('Your own setting is still what runs'));

is('3 · a new person, holding nothing, gets the default', newStarter.value, null);
is('3 · which the screen reports as "not set", not as a company value', newStarter.source, 'default');
is('3 · the tag says so', sourceTag(newStarter), 'Not set');
ok('3 · they are locked all the same, with nothing to freeze',
  newStarter.locked === true && newStarter.freezesOwnValue === false);

/* THE WHOLE POINT, ASSERTED AS ONE LINE: locking alone switched nothing on. */
ok('3 · LOCKING ALONE TURNED NOBODY\'S RECORDING ON',
  [alex, briony, newStarter].filter((r) => recordingOn(r) === true).length === 1);

/* And the three groups really are three different results. */
ok('three tests, three different results',
  t1Overridden.editable === true &&
  t2.editable === false && t2.freezesOwnValue === false &&
  alex.editable === false && alex.freezesOwnValue === true);

/* ============================ THE SAME TABLE, VOICEMAIL-TO-EMAIL ========= */

/* The voicemail node's real shape on 181 (mcm_1787817157170):
   `voicemail_pin: { users: [], value: '', override: false, voicemail_to_text: 'YES' }`.
   A different value shape from recording's, which is the point of repeating it. */
const companyVoicemail = (toText, flags) => ({
  voicemail_pin: Object.assign({ users: [], voicemail_to_text: toText, override: flags.apply }, flags),
});
const personVoicemail = (toText) => ({ voicemail_pin: { users: [], value: '', voicemail_to_text: toText } });
const toText = (resolved) => (resolved.value ? resolved.value.voicemail_to_text : null);

const vmDefault = resolveSetting({
  key: 'voicemail',
  company: companyVoicemail('YES', { apply: true, locked: false }),
  person: personVoicemail('NO'),
});
is('voicemail · a value with no lock is overridden by the person', toText(vmDefault), 'NO');
ok('voicemail · and stays editable', vmDefault.editable === true);

const vmRequired = resolveSetting({
  key: 'voicemail',
  company: companyVoicemail('YES', { apply: true, locked: true }),
  person: personVoicemail('NO'),
});
is('voicemail · a lock WITH a value replaces theirs', toText(vmRequired), 'YES');
ok('voicemail · and they cannot change it', vmRequired.editable === false);

const vmFrozenYes = resolveSetting({
  key: 'voicemail',
  company: { voicemail_pin: { apply: false, locked: true, override: false } },
  person: personVoicemail('YES'),
});
const vmFrozenNo = resolveSetting({
  key: 'voicemail',
  company: { voicemail_pin: { apply: false, locked: true, override: false } },
  person: personVoicemail('NO'),
});
ok('voicemail · a lock with NO value freezes each person where they are',
  toText(vmFrozenYes) === 'YES' && toText(vmFrozenNo) === 'NO');
ok('voicemail · two people holding different values stay different',
  toText(vmFrozenYes) !== toText(vmFrozenNo));
ok('voicemail · both frozen on their own', vmFrozenYes.freezesOwnValue && vmFrozenNo.freezesOwnValue);

/* ============================ PER FEATURE, NOT GLOBAL ==================== */

/* §3.1: international dialling carries its value on the PERSON and the switch
   reads it there (dialplan_service.py `international_refusal`). No company rule
   and no lock may take it over — that is what the table is for. */
const intlPerson = resolveSetting({
  key: 'international_calling',
  company: { international_calling: { enabled: false, apply: true, locked: true } },
  person: { international_calling: { enabled: true } },
});
is('international dialling keeps the PERSON\'S value', intlPerson.value.enabled, true);
is('and reports the person as the source', intlPerson.source, 'person');
ok('a company flag cannot lock it', intlPerson.locked === false && intlPerson.editable === true);
is('because the table says it is not lockable', isLockable('international_calling'), false);
is('and lives at one level only', featureFor('international_calling').levels, ['person']);

/* The control of the same shape: recording IS lockable from the company, and
   the identical fixture proves it. A zero here would otherwise prove nothing. */
const controlLockable = resolveSetting({
  key: 'recording',
  company: companyRecording(false, { apply: true, locked: true }),
  person: personRecording(true),
});
ok('CONTROL: the same shape DOES lock recording', controlLockable.locked === true);

/* An undeclared key is not governed, and is not invented into a lock either. */
const unknown = resolveSetting({ key: 'not_a_real_feature', company: t2Company, person: null });
ok('an undeclared feature is editable and sourceless',
  unknown.editable === true && unknown.source === 'default' && unknown.lockable === false);

/* ============================ THE TABLE ITSELF =========================== */

is('the table is pinned to the deployed registry version', REGISTRY_VERSION, 4);
is('and to the deployed precedence', LEVELS, ['company', 'office', 'person']);
is('the table agrees with POLICY_FIELDS and RULE_NODE_PATHS', featureTableDrift(), []);
is('regional has no office level, as the deployed registry says',
  featureFor('regional').owners.office, 'sites.timezone');
is('role may not be inherited as a value', featureFor('role').inheritValue, false);
ok('every feature declares at least one level', FEATURE_KEYS.every((k) => featureFor(k).levels.length > 0));
is('an office may set recording', levelMaySet('recording', 'office'), true);
is('an office may NOT set international dialling', levelMaySet('international_calling', 'office'), false);

/* THE §10.4 LEAK, STATED AS A FACT ABOUT THE TABLE.
   Opening hours reaches a person through TWO columns: the settings blob that
   Preferences writes and the call_forwarding blob that My Phone writes. The
   switch reads the first and falls back to the second
   (dialplan_service.py:2891-2892). Only the first was ever guarded. */
is('opening hours can be written from two columns',
  personColumnsFor('business_hours'), ['settings', 'call_forwarding']);
is('and the greetings column carries the voicemail feature',
  personColumnsFor('voicemail'), ['settings', 'greetings']);
ok('so call_forwarding is a governed column at all',
  featuresInColumn('call_forwarding').map((f) => f.key).includes('business_hours'));
is('CONTROL: recording reaches a person through one column only',
  personColumnsFor('recording'), ['settings']);

console.log(`settings-resolver: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
