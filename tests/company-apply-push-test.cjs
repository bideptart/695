/* "Apply to everyone" — the write-time push.
 *
 * EVERY FIXTURE BELOW IS A REAL SHAPE READ FROM 181 (`reliablesite`, the runtime)
 * on 20 September 2026, read-only. The company nodes come from
 * `mcm_1787814329776.company_settings` and `mcm_1787817157170.company_settings`;
 * the person records from `mycountrymobile_db.users` on company
 * 1b3974fd-56ed-488f-9377-5a8e53bfbb30. Nothing on 181 was written.
 *
 * ONE RULE IN THE MODULE IS NOT DECIDED YET — whose value wins when a person has
 * already chosen. Owner decision D-1 said the company's; that answer was put back
 * to the owner the same day because the reference product cascades the other way
 * and locks instead. So group 1 below pins BOTH directions and pins the default
 * as 'keep', which is what the platform does today. Groups 2-4 exercise the
 * machinery under 'overwrite', because that is the direction where a bulk write
 * actually happens and therefore where the data loss lives.
 *
 * The groups, in the order of the risk:
 *
 *   1. THE DECISION POINT. Both answers, and the default.
 *   2. THE DATA LOSS. `/api/user/update` replaces the record, and a company leaf
 *      that is blank must not travel. Ten assertions exist only to prove a push
 *      does not delete somebody else's data — their after-hours extension, their
 *      voicemail PIN, their holidays, their greetings, their forwarding, their
 *      photo, their custom profile fields.
 *   3. THE RECORD. Overwriting a saved recording opt-out is named, not counted.
 *   4. THE UNDO. Every changed person can be put back with the same kind of write.
 */

const {
  APPLY_PUSH_FIELDS,
  FIELD_LABELS,
  OWN_CHOICE_RULE_DEFAULT,
  OWN_CHOICE_RULE_LABELS,
  asObject,
  buildApplyPushAudit,
  describePlan,
  describeRun,
  fieldPath,
  personHasOwnValue,
  personKeepsOwnValue,
  planApplyPush,
  pushableFields,
  readRecordingOptOut,
  valueForPerson,
} = require('./company-apply-push.build.cjs');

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

/* mcm_1787817157170.company_settings — the only tenant on 181 with apply on for
   recording AND operational_hours AND transcription AND display_number at once. */
const COMPANY = {
  recording: {
    apply: true,
    locked: true,
    override: true,
    automatic: {
      label: 'All',
      value: 'all',
      enabled: true,
      recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
    },
    on_demand: {
      enabled: false,
      recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3',
      recording_Off: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3',
    },
  },
  transcription: { enabled: true, apply: true, locked: false, override: true },
  ai_call_monitoring: { enabled: true, override: false },
  display_number: {
    masking: { type: 'N', label: 'None', value: '' },
    incoming: { label: 'Yes', value: true },
    apply: true,
    locked: false,
    override: true,
    show_number_if_blocked: 'NO',
  },
  voicemail_pin: { users: [], value: '', override: false, voicemail_to_text: 'YES' },
  operational_hours: {
    type: '24_hours',
    apply: true,
    value: {
      friday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      monday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      sunday: { end: '', open: false, start: '', is_checked: false },
      tuesday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      saturday: { end: '', open: false, start: '', is_checked: false },
      thursday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      wednesday: { end: '23:00', open: true, start: '10:00', is_checked: false },
    },
    locked: true,
    holidays: [],
    override: true,
    regional: {
      apply: true,
      locked: true,
      country: { name: 'India', label: 'India', value: 'India' },
      override: true,
      timezone: { label: 'Asia/Kolkata', value: 'Asia/Kolkata' },
      time_format: 12,
      country_code: { name: 'India', label: 'India (+91)', value: 'IN' },
    },
    /* THIS is the one that would have caused the outage. Blank and disabled,
       because the company page has no field for it, while 4,165 of 4,166 people
       on 181 have their own — 2,260 distinct values. */
    closed_hour_action: {
      type: '',
      value: '',
      enabled: false,
      personal: false,
      type_label: 'Send to Voicemail',
      value_label: '',
    },
  },
  /* 24 of 82 tenants store this section. It is NOT governed by apply — see the
     control assertion below. */
  greetings: {
    ring_tone: { label: 'Select', value: '', enabled: false, override: false },
    voicemail: { label: 'Select', value: '', enabled: false, override: false },
    on_hold_music: { label: 'Select', value: '', enabled: false, override: false },
    welcome_greeting: { label: 'Select', value: '', enabled: false, override: false },
  },
};

/* users.settings for bb1938ef-fe90-41a6-970d-c97b9deb6709 on 181: an ADMIN who
   has switched recording OFF for themselves, has 8 personal holidays, and whose
   after-hours calls go to extension 1000. */
const AAKASH_SETTINGS = {
  role: { label: 'ADMIN', value: '25b563ce-57fd-11f0-a62f-9600043a34b1' },
  group: { label: '', value: '' },
  recording: {
    automatic: {
      label: 'All',
      value: 'all',
      enabled: false,
      recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
    },
    on_demand: {
      enabled: false,
      recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3',
      recording_Off: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3',
    },
  },
  voicemail_pin: { users: [], value: '4821', voicemail_to_text: 'NO' },
  display_number: {
    masking: { type: 'N', label: 'None', value: '' },
    incoming: { label: 'Yes', value: true },
    show_number_if_blocked: 'NO',
  },
  operational_hours: {
    type: '24_hours',
    value: {
      friday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      monday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      sunday: { end: '', open: false, start: '', is_checked: false },
      tuesday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      saturday: { end: '', open: false, start: '', is_checked: false },
      thursday: { end: '23:00', open: true, start: '10:00', is_checked: false },
      wednesday: { end: '23:00', open: true, start: '10:00', is_checked: false },
    },
    holidays: [
      {
        to: '2026-01-26',
        from: '2026-01-26',
        name: 'Aakash User',
        type: 'VOICEMAIL',
        title: 'Republic Day',
        value: '1000',
        personal: true,
        type_label: 'Send to Voicemail',
      },
      {
        to: '2026-12-25',
        from: '2026-12-25',
        name: 'Aakash User',
        type: 'VOICEMAIL',
        title: 'Christmas Day',
        value: '1000',
        personal: true,
        type_label: 'Send to Voicemail',
      },
    ],
    regional: {
      country: { name: 'India', label: 'India', value: 'India' },
      timezone: { label: 'Asia/Kolkata', value: 'Asia/Kolkata' },
      time_format: 12,
      country_code: { name: 'India', label: 'India (+91)', value: 'IN' },
    },
    closed_hour_action: {
      type: 'VOICEMAIL',
      label: 'Aakash User',
      value: '1000',
      enabled: true,
      personal: true,
      type_label: 'Send to Voicemail',
      value_label: 'Select',
    },
  },
};

/* The record as the people endpoint hands it back: settings plus everything else
   that lives on the same row and that a full-record write can erase. */
const AAKASH = {
  uuid: 'bb1938ef-fe90-41a6-970d-c97b9deb6709',
  first_name: 'Aakash',
  last_name: 'User',
  job_title: 'Support',
  profile: 'bb1938ef-photo.png',
  caller_id: '+911234567890',
  site_uuid: 'site-9',
  role_uuid: '25b563ce-57fd-11f0-a62f-9600043a34b1',
  greetings: { welcome_greeting: { value: 'welcome-aakash.mp3', enabled: true } },
  call_forwarding: {
    incoming_calls: { device_options: [{ timeout: '30', label: '6 times / 30 secs' }] },
  },
  settings: {
    ...AAKASH_SETTINGS,
    company_profile_fields: { values: { f1: 'EMP-0042' } },
  },
};

/* e90f11d7 on 181: no personal holidays, own extension 8621, recording off. */
const USER_TWO = {
  uuid: 'e90f11d7-3ef0-4638-958e-8ded33956a44',
  first_name: 'User',
  last_name: 'two',
  role_uuid: '36a0d0d5-57fd-11f0-a62f-9600043a34b1',
  settings: {
    ...AAKASH_SETTINGS,
    role: { label: '36a0d0d5-57fd-11f0-a62f-9600043a34b1', value: '36a0d0d5-57fd-11f0-a62f-9600043a34b1' },
    voicemail_pin: { users: [], value: '', voicemail_to_text: 'NO' },
    operational_hours: {
      ...AAKASH_SETTINGS.operational_hours,
      holidays: [],
      closed_hour_action: {
        type: 'VOICEMAIL',
        label: 'User two',
        value: '8621',
        enabled: true,
        personal: true,
        type_label: 'Send to Voicemail',
        value_label: 'Select',
      },
    },
  },
};

/* ============================================ 1. THE DECISION POINT (D-1) */

is('seven fields, in the order APPLY_FIELDS uses on 181', APPLY_PUSH_FIELDS, [
  'regional',
  'display_number',
  'business_hours',
  'voicemail',
  'recording',
  'transcription',
  'ai_call_monitoring',
]);

ok('role is never pushed — it is a lock, not a copy', !APPLY_PUSH_FIELDS.includes('role'));

/* CONTROL for the greetings claim: the same list that finds five applied fields
   in this real company finds no greetings field at all. */
const applied = pushableFields(COMPANY);
ok('the applied fields are found (control for the greetings zero)', applied.length >= 4);
ok('greetings is not one of them', !applied.includes('greetings'));
ok('and greetings has no path in the governed map', (() => {
  try {
    return fieldPath('greetings') === 'greetings';
  } catch {
    return true;
  }
})());

is('recording, transcription, display_number, business_hours and regional apply',
  applied.sort(),
  ['business_hours', 'display_number', 'recording', 'regional', 'transcription'].sort());

ok('ai_call_monitoring has override:false — locked, not applied — so it is not pushed',
  !applied.includes('ai_call_monitoring'));
ok('voicemail_pin is override:false AND blank — not pushed', !applied.includes('voicemail'));

/* THE UNDECIDED RULE. The default must be today's behaviour, so that a caller
   with no opinion changes nothing about what the platform does. */
is('the default is keep — the behaviour that is live on 181 today',
  OWN_CHOICE_RULE_DEFAULT, 'keep');
ok('both settings have a plain-English label',
  !!OWN_CHOICE_RULE_LABELS.keep && !!OWN_CHOICE_RULE_LABELS.overwrite);

/* The decision function itself, on a real record. Aakash has chosen: recording
   off. He has a node at the rule path, which is exactly what the live resolver
   counts as `userHasValue`. */
is('a person with a node at the rule path has a value of their own',
  personHasOwnValue(AAKASH_SETTINGS, 'recording'), true);
is('a person with no node there does not',
  personHasOwnValue({ transcription: true }, 'recording'), false);
is('under keep, that person keeps theirs',
  personKeepsOwnValue(AAKASH_SETTINGS, 'recording', 'keep'), true);
is('under overwrite, they do not',
  personKeepsOwnValue(AAKASH_SETTINGS, 'recording', 'overwrite'), false);
is('and the default behaves as keep',
  personKeepsOwnValue(AAKASH_SETTINGS, 'recording'), true);

/* Direction A — the default, which is what the platform does today and what the
   reference product's Company -> Office -> User cascade does. */
const planKeep = planApplyPush({ companySettings: COMPANY, people: [AAKASH, USER_TWO] });
const keptAakash = planKeep.people[0];

/* Aakash chose recording for himself, and has never answered transcription.
   Under keep, the cascade gives him transcription and leaves his recording
   alone. That is R-1 working: most specific wins, per rule, not per person. */
ok('under keep, the rule this person answered is NOT written',
  !keptAakash.changes.some((c) => c.field === 'recording'));
is('their own recording value is untouched',
  keptAakash.payload.settings.recording.automatic.enabled, false);
ok('but a rule they never answered IS written',
  keptAakash.changes.some((c) => c.field === 'transcription'));
is('the company transcription value lands', keptAakash.payload.settings.transcription, true);

is('the dry run still says exactly what the other answer would do',
  planKeep.heldBackPeople, 2);
ok('and names the rules it held back',
  keptAakash.heldBack.some((c) => c.field === 'recording'));
ok('a person whose only governed rules are ones they answered is not written',
  planApplyPush({
    companySettings: { recording: COMPANY.recording },
    people: [AAKASH],
  }).people[0].payload === null);
is('the plan records which question it answered', planKeep.ownChoiceRule, 'keep');
ok('and the sentence does not let an admin read a held-back rule as a broken button',
  describePlan(planApplyPush({
    companySettings: { recording: COMPANY.recording },
    people: [AAKASH, USER_TWO],
  })).includes('lock it instead'));

/* Direction B — what owner decision D-1 asked for, pending the owner's answer on
   the divergence. Everything from here on runs under this, because this is the
   direction in which a bulk write happens at all. */
const plan = planApplyPush({
  companySettings: COMPANY,
  people: [AAKASH, USER_TWO],
  ownChoiceRule: 'overwrite',
});
const aakash = plan.people[0];

is('under overwrite, a person who already chose IS changed', aakash.outcome, 'changed');
ok('and the change is marked as overriding their own choice',
  aakash.changes.some((c) => c.field === 'recording' && c.overridesOwnChoice === true));
is('their recording is turned on', aakash.payload.settings.recording.automatic.enabled, true);
is('nothing is held back under overwrite', plan.heldBackPeople, 0);
is('the plan records which question it answered', plan.ownChoiceRule, 'overwrite');

/* The two directions differ ONLY in who is written. Neither changes what a
   written person ends up with, which is what makes the switch safe to move. */
const neverChose = { uuid: 'u-new', settings: { group: { label: '', value: '' } } };
const keepNew = planApplyPush({ companySettings: COMPANY, people: [neverChose] });
const overwriteNew = planApplyPush({
  companySettings: COMPANY, people: [neverChose], ownChoiceRule: 'overwrite',
});
is('a person who never chose is written either way',
  [keepNew.tally.changed, overwriteNew.tally.changed], [1, 1]);
is('and gets an identical result either way',
  keepNew.people[0].payload, overwriteNew.people[0].payload);

/* A rule the company locks but does not apply must NOT be pushed, under either
   answer. That is the read-time collapse the board rejected. */
const lockedOnly = planApplyPush({
  companySettings: {
    ...COMPANY,
    recording: { ...COMPANY.recording, apply: false, locked: true, override: false },
  },
  people: [AAKASH],
  ownChoiceRule: 'overwrite',
});
ok('locked-without-apply pushes nothing for that rule',
  !lockedOnly.people[0].changes.some((c) => c.field === 'recording'));
is('and the person keeps their own value',
  lockedOnly.people[0].payload.settings.recording.automatic.enabled, false);

/* ============================================== 2. THE DATA LOSS (10 of these) */

const settingsAfter = aakash.payload.settings;

is('D-LOSS 1: their own after-hours extension survives a blank company one',
  settingsAfter.operational_hours.closed_hour_action.value, '1000');
is('D-LOSS 2: and it stays enabled',
  settingsAfter.operational_hours.closed_hour_action.enabled, true);
is('D-LOSS 3: their own voicemail PIN survives a blank company PIN',
  settingsAfter.voicemail_pin.value, '4821');
is('D-LOSS 4: their personal holidays survive',
  settingsAfter.operational_hours.holidays.length, 2);
is('D-LOSS 5: the greetings key is echoed back untouched',
  aakash.payload.greetings, AAKASH.greetings);
is('D-LOSS 6: call forwarding is echoed back untouched',
  aakash.payload.call_forwarding, AAKASH.call_forwarding);
is('D-LOSS 7: the profile photo is echoed back', aakash.payload.profile, 'bb1938ef-photo.png');
is('D-LOSS 8: the caller ID is echoed back', aakash.payload.caller_id, '+911234567890');
is('D-LOSS 9: custom profile field values survive',
  settingsAfter.company_profile_fields.values.f1, 'EMP-0042');
is('D-LOSS 10: their role node is not rewritten from the company',
  settingsAfter.role, AAKASH.settings.role);

/* A blank must not travel, but an explicit false must. That distinction is the
   whole of the safety rule, so both halves are pinned. */
const explicitFalse = planApplyPush({
  companySettings: {
    ...COMPANY,
    transcription: { enabled: false, apply: true, locked: false, override: true },
  },
  people: [{ uuid: 'u', settings: { transcription: true } }],
  ownChoiceRule: 'overwrite',
});
is('an explicit false DOES travel — it is an answer',
  explicitFalse.people[0].payload.settings.transcription, false);

const blankCompany = planApplyPush({
  companySettings: {
    ...COMPANY,
    display_number: {
      apply: true,
      override: true,
      masking: { type: '', label: '', value: '' },
      incoming: { label: '', value: '' },
      show_number_if_blocked: '',
    },
  },
  people: [{ uuid: 'u', settings: { display_number: { masking: { type: 'P', value: '+441' } } } }],
  ownChoiceRule: 'overwrite',
});
ok('an all-blank company node changes nobody',
  !blankCompany.people[0].changes.some((c) => c.field === 'display_number'));

/* Merging, not replacing: a company holiday is ADDED to the person's own. */
const withCompanyHoliday = planApplyPush({
  companySettings: {
    ...COMPANY,
    operational_hours: {
      ...COMPANY.operational_hours,
      holidays: [{ from: '2026-08-15', to: '2026-08-15', title: 'Independence Day' }],
    },
  },
  people: [AAKASH],
  ownChoiceRule: 'overwrite',
});
const holidays = withCompanyHoliday.people[0].payload.settings.operational_hours.holidays;
is('the company holiday is added, the person keeps both of theirs', holidays.length, 3);
is('the person\'s own day is still first and still theirs', holidays[0].title, 'Republic Day');
is('the company\'s day is appended', holidays[2].title, 'Independence Day');

/* A day both lists name is not duplicated, and the person's wording wins. */
const sameDay = planApplyPush({
  companySettings: {
    ...COMPANY,
    operational_hours: {
      ...COMPANY.operational_hours,
      holidays: [{ from: '2026-12-25', to: '2026-12-25', title: 'Christmas Day' }],
    },
  },
  people: [AAKASH],
  ownChoiceRule: 'overwrite',
});
is('a day both lists name appears once',
  sameDay.people[0].payload.settings.operational_hours.holidays.length, 2);

/* The rule flags themselves must never land on a person. */
ok('no apply flag is copied onto the person', settingsAfter.recording.apply === undefined);
ok('no locked flag is copied onto the person', settingsAfter.recording.locked === undefined);
ok('no override flag is copied onto the person', settingsAfter.recording.override === undefined);
ok('nor inside the nested regional block',
  settingsAfter.operational_hours.regional.apply === undefined);

/* The timezone the company set DOES land — that is the rule working. */
is('the company time zone lands on the person',
  settingsAfter.operational_hours.regional.timezone.value, 'Asia/Kolkata');

/* The input is never mutated. */
is('the person record handed in is unchanged',
  AAKASH.settings.recording.automatic.enabled, false);
is('the company record handed in is unchanged', COMPANY.recording.apply, true);

/* Settings held as encoded text still work — some endpoints return strings. */
const encoded = planApplyPush({
  companySettings: JSON.stringify(COMPANY),
  people: [{ uuid: 'u-enc', settings: JSON.stringify({ recording: { automatic: { enabled: false } } }) }],
  ownChoiceRule: 'overwrite',
});
is('a company blob held as text is parsed', encoded.fields.length, plan.fields.length);
is('a person blob held as text is parsed and written back as an object',
  encoded.people[0].payload.settings.recording.automatic.enabled, true);

/* Absent values are LEFT OUT, never sent blank. */
const sparse = planApplyPush({
  companySettings: COMPANY,
  people: [{ uuid: 'u-sparse', first_name: 'Sam', settings: { recording: { automatic: { enabled: false } } } }],
});
const sparsePayload = sparse.people[0].payload;
ok('no caller id is omitted, not blanked', !('caller_id' in sparsePayload));
ok('no site is omitted, not blanked', !('site_uuid' in sparsePayload));
ok('no greetings key is omitted, not blanked', !('greetings' in sparsePayload));
ok('no forwarding key is omitted, not blanked', !('call_forwarding' in sparsePayload));
ok('no profile photo is omitted, not blanked', !('profile' in sparsePayload));

/* ======================================================= 3. THE RECORD */

is('the recording opt-out override is detected', aakash.recordingOptOutOverridden, true);
is('both people are named, not counted', plan.recordingOverrides.length, 2);
is('and they are named by uuid and name',
  plan.recordingOverrides[0],
  { uuid: 'bb1938ef-fe90-41a6-970d-c97b9deb6709', name: 'Aakash User' });

/* Somebody who already had recording ON is changed by other fields but is NOT an
   override — turning on what is already on is not overruling anybody. */
const alreadyOn = planApplyPush({
  companySettings: COMPANY,
  people: [{
    uuid: 'u-on',
    settings: { ...AAKASH_SETTINGS, recording: { automatic: { enabled: true, value: 'all', label: 'All' } } },
  }],
});
is('a person already recording is not counted as an override',
  alreadyOn.recordingOverrides.length, 0);

is('readRecordingOptOut reads a real opt-out', readRecordingOptOut(AAKASH_SETTINGS), true);
is('and a real opt-in', readRecordingOptOut({ recording: { automatic: { enabled: true } } }), false);
is('a person with no recording node at all reads as opted out', readRecordingOptOut({}), true);

const audit = buildApplyPushAudit({
  plan,
  actorUuid: 'admin-1',
  actorName: 'Priya Admin',
  companyUuid: '1b3974fd-56ed-488f-9377-5a8e53bfbb30',
  at: new Date('2026-09-20T11:00:00.000Z'),
});
is('the audit names the action', audit.action, 'company.apply_push');
is('the audit names who did it', audit.actor_name, 'Priya Admin');
is('the audit carries the time', audit.at, '2026-09-20T11:00:00.000Z');
is('the audit names every overridden opt-out', audit.recording_overrides.length, 2);
is('the audit counts who changed', audit.people_changed, 2);
is('the audit carries an undo for every changed person', audit.undo.length, 2);

/* ========================================================= 4. THE UNDO */

is('a changed person carries an undo payload', typeof aakash.undo, 'object');
is('the undo restores their recording opt-out',
  aakash.undo.settings.recording.automatic.enabled, false);
is('the undo restores their exact prior settings blob',
  aakash.undo.settings, AAKASH.settings);
is('the undo is the same SHAPE of write as the change',
  Object.keys(aakash.undo).sort(), Object.keys(aakash.payload).sort());
is('the undo carries the same identity', aakash.undo.uuid, AAKASH.uuid);

/* Running the push again after it has run is a no-op, which is what makes a
   half-failed run safe to retry. */
const second = planApplyPush({
  companySettings: COMPANY,
  people: [{ ...AAKASH, settings: aakash.payload.settings }],
});
is('a second run changes nobody', second.tally.changed, 0);
is('and reports them as already matching', second.people[0].outcome, 'unchanged');
is('and builds no payload for them', second.people[0].payload, null);

/* ==================================================== dry run and wording */

is('the tally counts the run', plan.tally, { changed: 2, unchanged: 0, skipped: 0 });
/* On the real company, opening hours end up IDENTICAL to what this person
   already has, so business_hours reports unchanged and there is nothing to
   preserve. That is the honest result and is asserted as such. */
is('an unchanged rule produces no preserved note', aakash.preserved.length, 0);
ok('and business hours are reported as already matching',
  aakash.unchanged.includes('business_hours'));

/* The notes appear when business hours ARE pushed — the company holiday case
   above. This is where a person could lose their own after-hours extension and
   their own days off, so this is where the screen must say they did not. */
const pushedHours = withCompanyHoliday.people[0];
ok('the preserved notes say the after-hours extension was kept',
  pushedHours.preserved.some((note) => note.message.includes('1000')));
ok('and that holidays were kept and added to',
  pushedHours.preserved.some((note) => note.message.includes('holiday')));

/* The PIN note only appears when voicemail is actually being pushed. On this
   real company `voicemail_pin` is `override: false` — locked, not applied — so
   the rule never runs and there is nothing to preserve. Asserted from a company
   that DOES push it, so the note is proven rather than assumed absent. */
const pushesVoicemail = planApplyPush({
  companySettings: {
    ...COMPANY,
    voicemail_pin: { users: [], value: '', apply: true, locked: false, voicemail_to_text: 'YES' },
  },
  people: [AAKASH],
  ownChoiceRule: 'overwrite',
});
ok('when voicemail IS pushed, the kept PIN is reported',
  pushesVoicemail.people[0].preserved.some((note) => note.message.includes('voicemail PIN')));
is('and the PIN itself is untouched',
  pushesVoicemail.people[0].payload.settings.voicemail_pin.value, '4821');
is('while the company voicemail-to-text answer does land',
  pushesVoicemail.people[0].payload.settings.voicemail_pin.voicemail_to_text, 'YES');

ok('the dry-run sentence leads with the recording warning',
  describePlan(plan).startsWith('2 people turned call recording OFF'));
ok('and says how many change', describePlan(plan).includes('2 people will be changed.'));

is('a company with no apply rule says so plainly',
  describePlan(planApplyPush({ companySettings: { recording: { automatic: { enabled: true } } }, people: [AAKASH] })),
  'No company rule is set to apply to everyone, so there is nothing to send.');

ok('a run where nothing changes says so in words, not as a zero',
  describePlan(second).includes('Nothing will be changed.'));

ok('a failed run says the others went through',
  describeRun({ changed: 5, unchanged: 1, skipped: 0, failed: 2 }).includes('can be run again safely'));
is('an empty run is not reported as a success',
  describeRun({ changed: 0, unchanged: 0, skipped: 0, failed: 0 }),
  'Nothing to do — nobody was selected.');

/* ============================================================== plumbing */

is('every field has a plain-English label',
  APPLY_PUSH_FIELDS.filter((f) => !FIELD_LABELS[f]).length, 0);
is('business_hours owns operational_hours', fieldPath('business_hours'), 'operational_hours');
is('regional is nested inside it', fieldPath('regional'), 'operational_hours.regional');
is('voicemail owns voicemail_pin', fieldPath('voicemail'), 'voicemail_pin');

is('asObject survives rubbish', asObject('not json'), {});
is('asObject survives an array', asObject([1, 2]), {});
is('valueForPerson says undefined when the company is silent',
  valueForPerson({}, AAKASH_SETTINGS, 'recording'), undefined);

is('no people is not a crash', planApplyPush({ companySettings: COMPANY, people: [] }).tally,
  { changed: 0, unchanged: 0, skipped: 0 });
is('no company is not a crash', planApplyPush({ companySettings: null, people: [AAKASH] }).fields, []);
is('narrowing to one field pushes only that one',
  planApplyPush({ companySettings: COMPANY, people: [AAKASH], fields: ['recording'] }).fields,
  ['recording']);
is('narrowing to a field the company does not apply pushes nothing',
  planApplyPush({ companySettings: COMPANY, people: [AAKASH], fields: ['ai_call_monitoring'] }).tally.changed,
  0);

/* USER_TWO: no personal holidays, blank own PIN. The company PIN is blank too,
   so nothing is written there either — a blank over a blank is still a blank. */
const two = plan.people[1];
is('a person with no holidays of their own gets the company list',
  two.payload.settings.operational_hours.holidays, []);
is('a blank company PIN over a blank person PIN leaves it blank',
  two.payload.settings.voicemail_pin.value, '');
is('their own after-hours extension is still theirs',
  two.payload.settings.operational_hours.closed_hour_action.value, '8621');

console.log(`company-apply-push: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
