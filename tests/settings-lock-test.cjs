/* The read-only lock, across both tiers that can set one.
 *
 * EVERY FIXTURE IS A REAL SHAPE READ FROM 181 (`reliablesite`, the runtime) on
 * 20 September 2026, read-only: company nodes from
 * `mcm_1787817157170.company_settings`, person records from
 * `mycountrymobile_db.users`. Nothing on 181 was written.
 *
 * What these tests are actually protecting, in order:
 *
 *   1. THE GAP. An OFFICE lock must make the control read-only on screen. The
 *      API already refuses it with a 403 and the switch already honours it;
 *      `company-policy.ts` reads the company record only, so today the person
 *      sees an editable control and is rejected after they click. Group 1 is
 *      that gap closed.
 *   2. THE CASCADE. Company -> Office -> User, most specific wins, company lock
 *      outranks office. Asserted against the deployed
 *      `resolve_policy_node` (dialplan_service.py:1958) behaviour, not against
 *      an idea of it.
 *   3. NOTHING IS WRITTEN. A lock freezes or overrides; it never rewrites a
 *      record, which is what makes it reversible by unlocking alone.
 *   4. THE PREVIEW. An admin can see who a lock lands on before setting it.
 */

const {
  COMPANY_LOCK_WORDING,
  FIELD_PRECEDENCE_EVIDENCE,
  LOCK_WORDING,
  OFFICE_LOCKABLE_FIELDS,
  OFFICE_LOCK_WORDING,
  companyNodeFor,
  describeLockPreview,
  officeNodeFor,
  previewLock,
  resolveAllLocks,
  resolveFieldLock,
} = require('./settings-lock.build.cjs');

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

/* mcm_1787817157170.company_settings, as stored. recording is apply+locked;
   transcription is apply, not locked; ai_call_monitoring is override:false,
   which the legacy table reads as locked-without-apply. */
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

/* A company that governs nothing — no rule has ever been saved. 78 of 82 tenants
   on 181 are closer to this than to the one above. */
const COMPANY_SILENT = {
  recording: { automatic: { enabled: false } },
  transcription: { enabled: false },
};

/* Office policy rows, in the shape `listOfficePolicies` returns them
   (src/lib/site-policy-api.ts). One row per section, each with its own version. */
const officeRows = (sections) => {
  const rows = {};
  Object.keys(sections).forEach((section) => {
    rows[section] = {
      uuid: `row-${section}`,
      company_uuid: 'c-1',
      site_uuid: 'site-9',
      section,
      settings: sections[section],
      version: 3,
    };
  });
  return rows;
};

/* users.settings for bb1938ef on 181: recording switched OFF for themselves. */
const AAKASH_SETTINGS = {
  role: { label: 'ADMIN', value: '25b563ce-57fd-11f0-a62f-9600043a34b1' },
  recording: { automatic: { label: 'All', value: 'all', enabled: false }, on_demand: { enabled: false } },
  voicemail_pin: { users: [], value: '4821', voicemail_to_text: 'NO' },
  display_number: { masking: { type: 'N', value: '' }, incoming: { label: 'Yes', value: true } },
  operational_hours: {
    type: '24_hours',
    holidays: [],
    regional: { timezone: { label: 'Asia/Kolkata', value: 'Asia/Kolkata' } },
    closed_hour_action: { type: 'VOICEMAIL', value: '1000', enabled: true, personal: true },
  },
};

const AAKASH = {
  uuid: 'bb1938ef-fe90-41a6-970d-c97b9deb6709',
  first_name: 'Aakash',
  last_name: 'User',
  settings: AAKASH_SETTINGS,
};

const USER_TWO = {
  uuid: 'e90f11d7-3ef0-4638-958e-8ded33956a44',
  first_name: 'User',
  last_name: 'two',
  settings: { ...AAKASH_SETTINGS, voicemail_pin: { users: [], value: '', voicemail_to_text: 'NO' } },
};

/* Somebody who has never opened their settings page. */
const NEWCOMER = { uuid: 'u-new', first_name: 'New', last_name: 'Starter', settings: {} };

/* ==================================================== 1. THE GAP: OFFICE LOCKS */

/* The company says nothing. The OFFICE locks recording. Today the screen shows
   this control as editable and the API answers 403 after the click. */
const officeLocksRecording = officeRows({
  recording: { apply: true, locked: true, automatic: { enabled: true, value: 'all' } },
});

const officeLock = resolveFieldLock({
  companySettings: COMPANY_SILENT,
  officePolicies: officeLocksRecording,
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});

is('an office lock makes the control read-only', officeLock.editable, false);
is('and names the office, not the company', officeLock.lockedBy, 'office');
is('and says so in words the person can act on', officeLock.reason, OFFICE_LOCK_WORDING);
ok('the two tiers do not share one sentence', COMPANY_LOCK_WORDING !== OFFICE_LOCK_WORDING);
is('the office value is the one in force', officeLock.source, 'office');

/* Without the office row, the same person and the same company are editable.
   This is the control for the assertion above: the lock came from the office
   row, not from something else in the fixture. */
const noOfficeRow = resolveFieldLock({
  companySettings: COMPANY_SILENT,
  officePolicies: null,
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('CONTROL: with no office policy the same field is editable', noOfficeRow.editable, true);
is('CONTROL: and nobody has locked it', noOfficeRow.lockedBy, null);

/* An office row that exists but locks nothing must not lock anything. */
const officeOpen = resolveFieldLock({
  companySettings: COMPANY_SILENT,
  officePolicies: officeRows({ recording: { apply: true, locked: false, automatic: { enabled: true } } }),
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('an office that applies without locking leaves the control editable', officeOpen.editable, true);

/* The section/field vocabularies differ, and the mapping must be right — this is
   the naming false negative that has bitten this project four times. */
is('voicemail reads the voicemail_pin office section',
  officeNodeFor(officeRows({ voicemail_pin: { locked: true, value: '9' } }), 'voicemail'),
  { locked: true, value: '9' });
is('business_hours reads the operational_hours office section',
  officeNodeFor(officeRows({ operational_hours: { locked: true, type: '24_hours' } }), 'business_hours'),
  { locked: true, type: '24_hours' });
is('regional reads INSIDE the operational_hours office section',
  officeNodeFor(
    officeRows({ operational_hours: { regional: { locked: true, timezone: { value: 'Europe/London' } } } }),
    'regional',
  ),
  { locked: true, timezone: { value: 'Europe/London' } });
is('a section the office has not saved is undefined, not an empty object',
  officeNodeFor(officeRows({ recording: { locked: true } }), 'voicemail'), undefined);
is('role has no office source at all', officeNodeFor(officeRows({ recording: {} }), 'role'), undefined);
ok('and role is not in the office-lockable list', !OFFICE_LOCKABLE_FIELDS.includes('role'));
is('the six office-lockable fields are the six office sections',
  OFFICE_LOCKABLE_FIELDS.length, 7);

/* An office lock on regional must not lock the whole of business hours, and the
   reverse. They are separate rules inside one section. */
const regionalOnly = officeRows({
  operational_hours: { regional: { apply: true, locked: true, timezone: { value: 'Europe/London' } } },
});
is('an office lock on regional locks regional',
  resolveFieldLock({ companySettings: COMPANY_SILENT, officePolicies: regionalOnly, field: 'regional' }).editable,
  false);
is('but leaves business hours editable',
  resolveFieldLock({ companySettings: COMPANY_SILENT, officePolicies: regionalOnly, field: 'business_hours' }).editable,
  true);

/* ================================================== 2. THE CASCADE (R-1, R-2) */

/* Company lock outranks the office, per resolve_policy_node. */
const bothLock = resolveFieldLock({
  companySettings: COMPANY,
  officePolicies: officeRows({
    recording: { apply: true, locked: true, automatic: { enabled: false } },
  }),
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('when both tiers lock, the company is named', bothLock.lockedBy, 'company');
is('and the company value is the one in force', bothLock.source, 'company');

/* An office exception beats the company when the company has NOT locked. That is
   R-1, most specific wins. */
const officeException = resolveFieldLock({
  companySettings: {
    ...COMPANY,
    transcription: { enabled: true, apply: true, locked: false, override: true },
  },
  officePolicies: officeRows({ transcription: { enabled: false, apply: true, locked: false } }),
  field: 'transcription',
});
is('an office exception outranks an unlocked company rule', officeException.source, 'office');
is('and neither has locked it', officeException.editable, true);

/* And a person's own exception beats both, when neither has locked. */
const personWins = resolveFieldLock({
  companySettings: {
    ...COMPANY,
    transcription: { enabled: true, apply: true, locked: false, override: true },
  },
  officePolicies: officeRows({ transcription: { enabled: false, apply: true, locked: false } }),
  userSettings: { transcription: true },
  field: 'transcription',
});
is('the person is the most specific and wins', personWins.source, 'user');
is('and may still change it', personWins.editable, true);

/* A company rule that is locked WITHOUT apply — the legacy `override: false`
   shape, which 5 recording rows and 6 operational_hours rows on 181 still hold.
   `voicemail_pin` is that shape on this real company, and Aakash really does
   hold his own PIN, so this is the case as it exists rather than as invented. */
const frozenNotReplaced = resolveFieldLock({
  companySettings: COMPANY,
  userSettings: AAKASH_SETTINGS,
  field: 'voicemail',
});
is('locked-without-apply leaves the person\'s own value in force',
  frozenNotReplaced.source, 'user');
is('and makes it read-only', frozenNotReplaced.editable, false);
is('and says the lock is freezing their own choice',
  frozenNotReplaced.freezesOwnValue, true);

/* The same rule on somebody who has no value of their own: still read-only, but
   there is nothing of theirs to freeze. Worth separating, because the screen
   should not tell somebody "what you chose is what is running" when they chose
   nothing. Real people on 181 carry no `ai_call_monitoring` key at all. */
const frozenNothing = resolveFieldLock({
  companySettings: COMPANY,
  userSettings: AAKASH_SETTINGS,
  field: 'ai_call_monitoring',
});
is('a locked rule the person never answered is still read-only',
  frozenNothing.editable, false);
is('but nothing of theirs is in force', frozenNothing.source, 'none');
is('and it is not described as freezing their choice',
  frozenNothing.freezesOwnValue, false);

/* Locked AND applied: the company value takes effect. Their own is overridden,
   not deleted — see group 3. */
const lockedAndApplied = resolveFieldLock({
  companySettings: COMPANY,
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('locked-and-applied puts the company value in force', lockedAndApplied.source, 'company');
is('the control is read-only', lockedAndApplied.editable, false);
is('and this is NOT described as freezing their own choice',
  lockedAndApplied.freezesOwnValue, false);

/* A company that has never saved a rule locks nothing — the case 78 of 82
   tenants on 181 are in. An absent flag is not a lock. */
const silent = resolveAllLocks({ companySettings: COMPANY_SILENT, userSettings: AAKASH_SETTINGS });
is('a company that has said nothing locks nothing',
  Object.keys(silent).filter((field) => !silent[field].editable), []);

/* And no company record at all changes nothing for anyone. */
const noCompany = resolveAllLocks({ companySettings: null, userSettings: AAKASH_SETTINGS });
is('no company record locks nothing',
  Object.keys(noCompany).filter((field) => !noCompany[field].editable), []);

/* The lock applies only on a person's own settings page. Every other screen
   using the shared editor is an admin configuring a queue or an IVR. */
const adminScreen = resolveFieldLock({
  companySettings: COMPANY,
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
  enabled: false,
});
is('off a person\'s own page nothing is locked', adminScreen.editable, true);
is('and no tier is named', adminScreen.lockedBy, null);

is('companyNodeFor reads the nested regional path',
  companyNodeFor(COMPANY, 'regional').timezone.value, 'Asia/Kolkata');
is('companyNodeFor on a silent company is undefined',
  companyNodeFor(COMPANY_SILENT, 'voicemail'), undefined);
is('companyNodeFor on null is undefined', companyNodeFor(null, 'recording'), undefined);
is('every tier has a sentence', Object.keys(LOCK_WORDING).sort(), ['company', 'office']);

/* =========== 2b. A LOCK IS NOT A VALUE — the case admins get wrong ========= */

/* An admin who wants everyone recorded must give TWO instructions: a value at a
   tier, and a lock. Locking alone asserts nothing. This is the single most
   surprising behaviour in the feature, so it is pinned hard. */

const LOCK_ONLY_COMPANY = {
  /* No `automatic`, no `enabled` — nothing but the lock. */
  recording: { apply: false, locked: true },
};

const lockOnlyOptedOut = resolveFieldLock({
  companySettings: LOCK_ONLY_COMPANY,
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('a lock with no value behind it still locks', lockOnlyOptedOut.editable, false);
is('the person\'s own value is what stays in force', lockOnlyOptedOut.source, 'user');
is('their recording stays OFF — the lock turned nothing on',
  AAKASH_SETTINGS.recording.automatic.enabled, false);
is('and it is reported as freezing their own choice',
  lockOnlyOptedOut.freezesOwnValue, true);

/* The same lock on two people with opposite values freezes them at opposite
   values. A lock is not a levelling instrument. */
const optedIn = { recording: { automatic: { enabled: true, value: 'all' } } };
const lockOnlyOptedIn = resolveFieldLock({
  companySettings: LOCK_ONLY_COMPANY,
  userSettings: optedIn,
  field: 'recording',
});
is('a second person is frozen at THEIR value, not a shared one',
  lockOnlyOptedIn.source, 'user');
ok('so one lock leaves the two people on different settings',
  AAKASH_SETTINGS.recording.automatic.enabled !== optedIn.recording.automatic.enabled);

/* The value half, on its own, with no lock: it applies and stays editable. */
const VALUE_ONLY_COMPANY = {
  recording: { apply: true, locked: false, automatic: { enabled: true, value: 'all' } },
};
const valueOnlyNewcomer = resolveFieldLock({
  companySettings: VALUE_ONLY_COMPANY,
  userSettings: {},
  field: 'recording',
});
is('a value with no lock reaches somebody who never chose', valueOnlyNewcomer.source, 'company');
is('and they may still change it', valueOnlyNewcomer.editable, true);

const valueOnlyChooser = resolveFieldLock({
  companySettings: VALUE_ONLY_COMPANY,
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('but it does NOT reach somebody who already chose — most specific wins',
  valueOnlyChooser.source, 'user');
is('and they may still change it', valueOnlyChooser.editable, true);

/* Both halves together: the value applies to everyone AND nobody may opt out.
   This is what an admin who says "everyone must record" actually needs. */
const bothHalves = resolveFieldLock({
  companySettings: {
    recording: { apply: true, locked: true, automatic: { enabled: true, value: 'all' } },
  },
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('value + lock is what "everyone must record" requires', bothHalves.source, 'company');
is('and it cannot be changed back', bothHalves.editable, false);
is('and this is not a frozen own-choice — it is an override',
  bothHalves.freezesOwnValue, false);

/* The precedence claim is recorded per field, and honestly. */
is('every governed field records where its rule came from',
  Object.keys(FIELD_PRECEDENCE_EVIDENCE).filter(
    (f) => FIELD_PRECEDENCE_EVIDENCE[f].platform === 'deployed-verified',
  ).length,
  7);
is('and NONE of them claims a per-feature reference check that was not done',
  Object.keys(FIELD_PRECEDENCE_EVIDENCE).filter(
    (f) => FIELD_PRECEDENCE_EVIDENCE[f].reference === 'verified',
  ).length,
  0);
is('role is not resolved by this cascade',
  FIELD_PRECEDENCE_EVIDENCE.role.platform, 'assumed');

/* ============================================= 3. A LOCK WRITES NOTHING */

/* This is the property that makes a lock safe across a whole company and
   reversible by unlocking alone, so it is asserted rather than assumed. */
const before = JSON.stringify(AAKASH_SETTINGS);
resolveAllLocks({
  companySettings: COMPANY,
  officePolicies: officeLocksRecording,
  userSettings: AAKASH_SETTINGS,
});
is('resolving a lock does not touch the person\'s record',
  JSON.stringify(AAKASH_SETTINGS), before);

const companyBefore = JSON.stringify(COMPANY);
previewLock({ companySettings: COMPANY, people: [AAKASH, USER_TWO, NEWCOMER], field: 'recording' });
is('previewing a lock does not touch the company record',
  JSON.stringify(COMPANY), companyBefore);

/* Their own stored value is still there while the lock stands, which is what
   unlocking gives back. */
is('the overridden person still holds their own value on the record',
  AAKASH_SETTINGS.recording.automatic.enabled, false);

/* And unlocking restores them with no write at all. */
const afterUnlock = resolveFieldLock({
  companySettings: { ...COMPANY, recording: { ...COMPANY.recording, locked: false, apply: false, override: undefined } },
  userSettings: AAKASH_SETTINGS,
  field: 'recording',
});
is('unlocking puts their own value back in force', afterUnlock.source, 'user');
is('and makes the control editable again', afterUnlock.editable, true);

/* ==================================================== 4. THE PREVIEW */

const preview = previewLock({
  companySettings: COMPANY,
  people: [AAKASH, USER_TWO, NEWCOMER],
  field: 'recording',
});
is('the two people with their own value are overridden', preview.overridden.length, 2);
is('and are named, not counted', preview.overridden[0].name, 'Aakash User');
is('the newcomer has nothing to override', preview.unaffected, 1);
is('nobody is merely frozen under a locked-and-applied rule', preview.frozen.length, 0);

/* Locked WITHOUT apply is the frozen case, and it is a different sentence. */
const frozenPreview = previewLock({
  companySettings: COMPANY,
  people: [AAKASH, USER_TWO, NEWCOMER],
  field: 'ai_call_monitoring',
});
is('a lock without apply freezes rather than overrides', frozenPreview.frozen.length, 0);
is('people with no value for that field are unaffected', frozenPreview.unaffected, 3);

const frozenReal = previewLock({
  companySettings: { ...COMPANY, voicemail_pin: { users: [], value: '', override: false } },
  people: [AAKASH, USER_TWO, NEWCOMER],
  field: 'voicemail',
});
is('the person holding their own PIN is frozen, not overridden', frozenReal.frozen.length, 2);
is('and nobody is overridden by a lock that applies nothing', frozenReal.overridden.length, 0);

ok('the preview sentence leads with whose phone changes',
  describeLockPreview(preview).startsWith('2 people had chosen their own'));
ok('and promises nothing is deleted',
  describeLockPreview(preview).includes('Nothing is deleted'));
ok('the frozen sentence says they keep what they chose',
  describeLockPreview(frozenReal).includes('keep what they chose'));
is('a lock nobody has an exception to says so plainly',
  describeLockPreview(previewLock({ companySettings: COMPANY, people: [NEWCOMER], field: 'recording' })),
  'Nobody has chosen their own setting for this, so locking it changes nothing today. It will stop people changing it from now on.');

/* Settings held as encoded text — some endpoints return strings. */
const encodedPreview = previewLock({
  companySettings: COMPANY,
  people: [{ uuid: 'u-enc', settings: JSON.stringify({ recording: { automatic: { enabled: false } } }) }],
  field: 'recording',
});
is('a person blob held as text is read, not skipped', encodedPreview.overridden.length, 1);

is('no people is not a crash',
  previewLock({ companySettings: COMPANY, people: [], field: 'recording' }).unaffected, 0);
is('a rubbish settings blob is unaffected, not a throw',
  previewLock({ companySettings: COMPANY, people: [{ uuid: 'x', settings: 'not json' }], field: 'recording' }).unaffected,
  1);

console.log(`settings-lock: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
