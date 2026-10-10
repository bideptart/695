/* Saving one account page must not erase another page's data.
 *
 * The seven pages of My Account each replace a whole JSON column, or in one case
 * the whole row. `account-record-save.ts` already stops a save from a load that
 * FAILED. These tests are about the other half — a load that SUCCEEDED, and a
 * save that leaves with less than it arrived with.
 *
 * -----------------------------------------------------------------------------
 * EVERY FIXTURE BELOW IS A REAL SHAPE, MEASURED ON 104.194.8.181
 *
 * Schema `mycountrymobile_db`, 20 September 2026, 4,185 user rows.
 *
 *   `settings` top-level keys, by rows carrying each:
 *     role 4165 · group 4165 · recording 4165 · voicemail_pin 4165 ·
 *     display_number 4165 · operational_hours 4165 · ai_call_monitoring 50 ·
 *     transcription 45 · international_calling 11 · away 1 · ringtone 1 ·
 *     vm_setting 1 · profile_fields 1 · scim_external_id 1
 *   `call_forwarding`: forward_calls 4167 · incoming_calls 4167 ·
 *     outgoing_calls 4167 · dnd 4152 · busy_action 38 · status 32
 *   `greetings`: ring_tone 4185 · voicemail 4185 · hold 4162 · welcome 4162 ·
 *     on_hold_music 23 · welcome_greeting 23
 *   `notification_settings`: notification_settings (the wrapper) 4175 ·
 *     sms/missed/voicemail/forgot_password (flat) 10
 *   `users` has 42 columns; of the six that carry erasable data,
 *     site_uuid is set on 4182 rows, greetings 4185, call_forwarding 4167,
 *     settings 4166, caller_id 39, profile 5.
 *
 * FOURTEEN settings keys, not six. The eight rare ones are the point: they are
 * what an allowlist written from memory destroys, and they include
 * `international_calling` (the only per-person key the switch reads) and
 * `scim_external_id` (how a provisioned person is matched to their directory
 * entry). Every page fixture below therefore carries all fourteen.
 *
 * -----------------------------------------------------------------------------
 * THE PAGES' REAL BUILDERS ARE USED, NOT COPIES
 *
 * buildPreferencesPayload, buildPersonalGreetingsPayload, mergeCallForwarding
 * and buildProfileUpdatePayload are imported and run. A test against a
 * re-implementation would prove only that the re-implementation is safe.
 *
 * NINE CATEGORIES:
 *   1 happy path · 2 missing and empty · 3 malformed · 4 shape and type
 *   5 boundary · 6 idempotency · 7 STALE AND CONCURRENT ·
 *   8 FAILURE AND RECOVERY · 9 controls
 * Plus one labelled section per page, which is where categories 1-5 land for
 * the seven URLs specifically.
 */

const {
  ACCOUNT_PAGES,
  ERASABLE_RECORD_COLUMNS,
  asObject,
  checkRecordIsolation,
  checkSectionIsolation,
  deepEqual,
  hasContent,
  rebaseOwnedKeys,
  staleKeys,
} = require('./account-section-isolation.build.cjs');

const { buildPreferencesPayload } = require('./preferences-payload.build.cjs');
const { buildPersonalGreetingsPayload } = require('./personal-greetings-payload.build.cjs');
const { mergeCallForwarding } = require('./call-forwarding-record.build.cjs');
const { buildProfileUpdatePayload } = require('./profile-update-payload.build.cjs');
const {
  buildNotificationSettingsPayload,
  readNotificationSettings,
} = require('./notification-settings-payload.build.cjs');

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

/* ---- Fixtures ------------------------------------------------------------ */

/* All fourteen keys. The six universal ones first, then the eight rare ones —
   the rare ones are what these tests are really watching. */
const REAL_SETTINGS = {
  role: 'USER',
  group: { value: 'sales', label: 'Sales' },
  recording: { automatic: { enabled: true, value: 'all' }, on_demand: { enabled: false } },
  voicemail_pin: { value: '481920', users: [], voicemail_to_text: 'YES' },
  display_number: {
    incoming: { type: 'caller' },
    masking: { type: 'none', label: 'None', value: '' },
    show_number_if_blocked: 'NO',
  },
  operational_hours: {
    type: 'custom_hours',
    value: [{ day: 'monday', open: '09:00', close: '17:00', enabled: true }],
    holidays: [{ name: 'Diwali', date: '2026-11-08' }],
    regional: { country: 'IN', timezone: { value: 'Asia/Kolkata' }, time_format: 24, country_code: '+91' },
    closed_hour_action: { enabled: true, type: 'VOICEMAIL', value: '1042', personal: true },
  },
  ai_call_monitoring: { enabled: true, sentiment: true },
  transcription: { enabled: true, language: 'en-IN' },
  international_calling: { enabled: true, countries: ['GB', 'IN'] },
  away: { enabled: true, from: '2026-12-20', to: '2026-12-31' },
  ringtone: { value: 'classic' },
  vm_setting: { transcribe: true },
  profile_fields: { values: { employee_id: 'E-1042' } },
  scim_external_id: 'okta|00u1f2g3h4',
};

/* The six keys no account page owns, and which every save must return. */
const NOT_PREFERENCES = [
  'international_calling',
  'away',
  'ringtone',
  'vm_setting',
  'profile_fields',
  'scim_external_id',
];

const REAL_CALL_FORWARDING = {
  forward_calls: { enabled: false, type: 'VOICEMAIL', value: '1042' },
  incoming_calls: { enabled: true, type: 'simultaneous', device_options: [{ type: 'web', status: true }] },
  outgoing_calls: { enabled: true, default_caller_id: '+441234567890' },
  dnd: false,
  busy_action: { enabled: true, type: 'VOICEMAIL', value: '1042' },
  status: 'online',
};

const REAL_GREETINGS = {
  ring_tone: { enabled: true, label: 'Classic', value: 'classic.wav' },
  voicemail: { enabled: true, label: 'Asha VM', value: 'vm-1042.wav' },
  hold: { enabled: true, label: 'Jazz', value: 'jazz.wav' },
  welcome: { enabled: true, label: 'Hello', value: 'hello.wav' },
  on_hold_music: { enabled: true, label: 'Jazz', value: 'jazz.wav' },
  welcome_greeting: { enabled: true, label: 'Hello', value: 'hello.wav' },
};

/* The shape 4,175 of 4,185 rows still carry. */
const NESTED_NOTIFICATIONS = {
  notification_settings: {
    voicemail: { email: true, socket: true, sms: false, push: true, phone: '' },
    missed: { email: true, socket: false, sms: true, push: false, phone: '+441234567890' },
    sms: { email: false, socket: true, sms: false, push: true, phone: '' },
    forgot_password: { email: true, socket: false, sms: true, push: false },
  },
};

const REAL_RECORD = {
  uuid: 'u-real-1',
  user_info: {
    uuid: 'u-real-1',
    first_name: 'Asha',
    last_name: 'Rao',
    job_title: 'Support Lead',
    extension: '1042',
    role: 'USER',
    role_uuid: 'r-user',
    site_uuid: 'site-mumbai',
    caller_id: '+441234567890',
    profile: 'avatars/asha.png',
  },
  settings: REAL_SETTINGS,
  greetings: REAL_GREETINGS,
  call_forwarding: REAL_CALL_FORWARDING,
  notification_settings: NESTED_NOTIFICATIONS,
};

/* The Preferences form, as the screen's eight setValue('settings.…') calls
   leave it. Deliberately holds nothing about the six keys it does not own. */
const PREFERENCES_FORM = {
  role: 'USER',
  group: { value: 'sales', label: 'Sales' },
  recording: { automatic: { enabled: false, value: 'none' }, on_demand: { enabled: true } },
  voicemail_pin: { value: '', users: [], voicemail_to_text: 'YES' },
  ai_call_monitoring: { enabled: false, sentiment: false },
  transcription: { enabled: false, language: 'en-GB' },
  display_number: {
    incoming: { type: 'caller' },
    masking: { type: { value: 'none', label: 'None' }, value: '' },
    show_number_if_blocked: 'NO',
  },
  operational_hours: {
    type: 'custom_hours',
    value: [{ day: 'monday', open: '08:00', close: '18:00', enabled: true }],
    holidays: [],
    regional: { country: 'IN', timezone: { value: 'Asia/Kolkata' }, time_format: 24, country_code: '+91' },
    closed_hour_action: { enabled: true, type: { value: 'VOICEMAIL' }, value: { value: '1042' }, personal: true },
  },
};

const GREETINGS_FORM = {
  welcome_greeting: { enabled: false, value: { label: 'Hello', value: 'hello.wav' } },
  voicemail: { enabled: true, value: { label: 'Asha VM 2', value: 'vm-1042-b.wav' } },
  ring_tone: { enabled: true, value: { label: 'Classic', value: 'classic.wav' } },
  on_hold_music: { enabled: true, value: { label: 'Jazz', value: 'jazz.wav' } },
};

const clone = (value) => JSON.parse(JSON.stringify(value));

/* ================================================================== */
/* PER PAGE — one section for each of the seven URLs                  */
/* ================================================================== */

/* ---- /account/profile ---------------------------------------------------- */

{
  const payload = buildProfileUpdatePayload({
    userInfoData: clone(REAL_RECORD),
    basic: { first_name: 'Asha', last_name: 'Rao-Patel', job_title: 'Support Lead' },
  });
  const report = checkRecordIsolation({
    loaded: REAL_RECORD,
    payload,
    owns: ACCOUNT_PAGES.profile.owns,
  });

  is('P1.1 profile: a name change erases no column', report.erased, []);
  is('P1.2 profile: and alters none either', report.altered, []);
  is('P1.3 profile: the save is allowed', report.ok, true);
  /* Named individually, because "the list was empty" is only reassuring if the
     list was being checked at all. */
  ok('P1.4 profile: the site survives', payload.site_uuid === 'site-mumbai');
  ok('P1.5 profile: the caller ID survives', payload.caller_id === '+441234567890');
  ok('P1.6 profile: the settings blob survives', deepEqual(payload.settings, REAL_SETTINGS));
  ok('P1.7 profile: the greetings survive', deepEqual(payload.greetings, REAL_GREETINGS));
  ok('P1.8 profile: the call rules survive', deepEqual(payload.call_forwarding, REAL_CALL_FORWARDING));
  ok('P1.9 profile: all fourteen settings keys survive',
    Object.keys(payload.settings).length === 14);
  ok('P1.10 profile: the voicemail PIN specifically survives',
    payload.settings.voicemail_pin.value === '481920');
}

{
  /* The photo is the one column this page owns, so replacing it is not erasure. */
  const payload = buildProfileUpdatePayload({
    userInfoData: clone(REAL_RECORD),
    basic: { first_name: 'Asha' },
    uploadedProfile: 'avatars/asha-new.png',
  });
  const report = checkRecordIsolation({
    loaded: REAL_RECORD,
    payload,
    owns: ACCOUNT_PAGES.profile.owns,
  });
  is('P1.11 profile: changing the photo is not an erasure', report.ok, true);
  is('P1.12 profile: nothing else changed', report.altered, []);
  ok('P1.13 profile: and the photo really did change', payload.profile === 'avatars/asha-new.png');
}

{
  /* Removing the photo deliberately clears it. Owned, so allowed — and the
     control is that it would be reported if the page did not own it. */
  const payload = buildProfileUpdatePayload({
    userInfoData: clone(REAL_RECORD),
    basic: { first_name: 'Asha' },
    isImageRemoved: true,
  });
  is('P1.14 profile: removing the photo is allowed',
    checkRecordIsolation({ loaded: REAL_RECORD, payload, owns: ACCOUNT_PAGES.profile.owns }).ok, true);
  is('P1.15 CONTROL the same save is refused if the page did not own the photo',
    checkRecordIsolation({ loaded: REAL_RECORD, payload, owns: [] }).erased, ['profile']);
}

/* ---- /account/preferences ------------------------------------------------ */

{
  const value = buildPreferencesPayload(clone(REAL_SETTINGS), clone(PREFERENCES_FORM));
  const report = checkSectionIsolation({
    stored: REAL_SETTINGS,
    next: value,
    owns: ACCOUNT_PAGES.preferences.owns,
  });

  is('P2.1 preferences: erases none of the six keys it does not own', report.erased, []);
  is('P2.2 preferences: and alters none of them', report.altered, []);
  is('P2.3 preferences: the save is allowed', report.ok, true);
  for (const key of NOT_PREFERENCES) {
    ok(`P2.4 preferences: ${key} survives`, deepEqual(value[key], REAL_SETTINGS[key]));
  }
  /* The one the switch reads. Named on its own because it is the one whose loss
     changes what happens on a real call. */
  ok('P2.5 preferences: international_calling survives intact',
    value.international_calling.enabled === true &&
    deepEqual(value.international_calling.countries, ['GB', 'IN']));
  /* The PIN guard inside buildPreferencesPayload: the form holds a blank
     placeholder and the stored value must win. */
  ok('P2.6 preferences: a blank PIN field does not clear the stored PIN',
    value.voicemail_pin.value === '481920');
  ok('P2.7 preferences: an owned key really did change, so the save did something',
    value.recording.automatic.enabled === false);
}

{
  /* The voicemail-PIN action on the same page, which also rewrites the whole
     column. It owns exactly one key. */
  const stored = clone(REAL_SETTINGS);
  const value = { ...stored, voicemail_pin: { ...stored.voicemail_pin, value: '135790' } };
  const report = checkSectionIsolation({ stored, next: value, owns: ['voicemail_pin'] });
  is('P2.8 preferences: setting a PIN erases nothing', report.erased, []);
  is('P2.9 preferences: and alters nothing else', report.altered, []);
  ok('P2.10 preferences: the PIN really changed', value.voicemail_pin.value === '135790');
}

{
  /* HONEST FINDING, recorded rather than hidden. `removeOverride` inside
     buildPreferencesPayload strips `override`, `apply` and `locked` from EVERY
     key it passes, including keys this page does not own. Measured on 181:
     0 of 4,165 records carry recording.locked, recording.apply or
     recording.override, with controls — recording.automatic on 4,164 and
     voicemail_pin.value on 4,165 — proving the query finds keys that are there.
     So the behaviour is real and currently touches nothing. This test pins it,
     so the day a company rule starts writing one of those flags onto a person,
     it is a visible failure and not a silent edit. */
  const storedWithFlag = clone(REAL_SETTINGS);
  storedWithFlag.international_calling.locked = true;
  const value = buildPreferencesPayload(storedWithFlag, clone(PREFERENCES_FORM));
  const report = checkSectionIsolation({
    stored: storedWithFlag,
    next: value,
    owns: ACCOUNT_PAGES.preferences.owns,
  });
  is('P2.11 preferences: a rule flag on an unowned key is stripped — ALTERED, not erased',
    report.altered, ['international_calling']);
  is('P2.12 preferences: and it is not treated as a failure', report.ok, true);
  ok('P2.13 preferences: the key itself and its contents are still there',
    value.international_calling.enabled === true &&
    deepEqual(value.international_calling.countries, ['GB', 'IN']));
  ok('P2.14 preferences: only the flag went', value.international_calling.locked === undefined);
}

/* ---- /account/phone ------------------------------------------------------ */

{
  const written = {
    forward_calls: { enabled: true, type: 'PHONE', value: '+447700900123' },
    incoming_calls: { enabled: true, type: 'sequential' },
    outgoing_calls: { enabled: true, default_caller_id: '+441234567890' },
    busy_action: { enabled: false },
    dnd: true,
  };
  const value = mergeCallForwarding(clone(REAL_CALL_FORWARDING), written);
  const report = checkSectionIsolation({
    stored: REAL_CALL_FORWARDING,
    next: value,
    owns: ACCOUNT_PAGES.phone.owns,
  });

  is('P3.1 phone: erases nothing it does not own', report.erased, []);
  is('P3.2 phone: alters nothing it does not own', report.altered, []);
  is('P3.3 phone: the save is allowed', report.ok, true);
  /* The one key on this column no account screen owns. Posting it moved the
     person's queue rows to On Break, so saving a ring time could log an agent
     out of their queues. */
  ok('P3.4 phone: the presence survives untouched', value.status === 'online');
  ok('P3.5 phone: the owned DND really did change', value.dnd === true);
  ok('P3.6 phone: the nested device options survive the incoming_calls merge',
    deepEqual(value.incoming_calls.device_options, REAL_CALL_FORWARDING.incoming_calls.device_options));
}

{
  /* Round 2 (5 Oct 2026): the Do Not Disturb schedule and priority callers
     are this page's keys too; presence still is not. */
  ok('P3.7 phone: owns dnd_schedule and priority_callers',
    ['dnd_schedule', 'priority_callers'].every((key) => ACCOUNT_PAGES.phone.owns.includes(key)));
  ok('P3.8 phone: still does not own the presence', !ACCOUNT_PAGES.phone.owns.includes('status'));

  const stored = {
    ...clone(REAL_CALL_FORWARDING),
    dnd_schedule: { enabled: true, days: ['mon'], start: '18:00', end: '08:00' },
    priority_callers: { enabled: true, list: [{ name: 'Mum', number: '+12125550123' }] },
  };
  const written = {
    forward_calls: { enabled: false },
    dnd: false,
    dnd_schedule: { enabled: false, days: ['mon', 'tue'], start: '19:00', end: '07:00' },
    priority_callers: { enabled: true, list: [] },
  };
  const value = mergeCallForwarding(clone(stored), written);
  const report = checkSectionIsolation({ stored, next: value, owns: ACCOUNT_PAGES.phone.owns });
  is('P3.9 phone: a round-2 save erases nothing', report.erased, []);
  is('P3.10 phone: and alters nothing it does not own', report.altered, []);
  ok('P3.11 phone: the presence survives a round-2 save', value.status === 'online');
  /* A writer that does not list the new keys (the admin drawer, the presence
     menu, the immediate DND switch) carries them through the merge. */
  const other = mergeCallForwarding(clone(stored), { dnd: true });
  ok('P3.12 phone: a dnd-only write keeps the schedule', deepEqual(other.dnd_schedule, stored.dnd_schedule));
  ok('P3.13 phone: and the priority list', deepEqual(other.priority_callers, stored.priority_callers));
}

/* ---- /account/notifications ---------------------------------------------- */

{
  /* The 4,175-row shape. The form holds the inner object, as `reset` leaves it. */
  const form = {
    voicemail: { email: false, socket: true, sms: false, push: true, phone: '' },
    missed: { email: true, socket: false, sms: true, push: false, phone: '+441234567890' },
    sms: { email: false, socket: true, sms: false, push: true, phone: '' },
  };
  const value = buildNotificationSettingsPayload({ storedColumn: NESTED_NOTIFICATIONS, form });
  const report = checkSectionIsolation({
    stored: readNotificationSettings(NESTED_NOTIFICATIONS),
    next: value,
    owns: ACCOUNT_PAGES.notifications.owns,
  });

  is('P4.1 notifications: erases nothing it does not own', report.erased, []);
  is('P4.2 notifications: alters nothing it does not own', report.altered, []);
  is('P4.3 notifications: the save is allowed', report.ok, true);
  ok('P4.4 notifications: the result is FLAT, which is the migration',
    value.notification_settings === undefined && !!value.voicemail);
  ok('P4.5 notifications: the owned change landed', value.voicemail.email === false);
  ok('P4.6 notifications: forgot_password is forced on, whatever was stored',
    value.forgot_password.email === true && value.forgot_password.sms === true);
}

{
  /* A key riding alongside the wrapper — no row on 181 has one, which is exactly
     why a screen built from form state alone would never have noticed losing it. */
  const stored = { ...clone(NESTED_NOTIFICATIONS), digest: { weekly: true, day: 'monday' } };
  const value = buildNotificationSettingsPayload({
    storedColumn: stored,
    form: { voicemail: { email: false, socket: true, sms: false, push: false } },
  });
  const report = checkSectionIsolation({
    stored: readNotificationSettings(stored),
    next: value,
    owns: ACCOUNT_PAGES.notifications.owns,
  });
  is('P4.7 notifications: an unknown neighbouring key is not erased', report.erased, []);
  ok('P4.8 notifications: and comes back intact', deepEqual(value.digest, { weekly: true, day: 'monday' }));
  /* The counter-proof: the code this replaced built the body from form state
     alone. Run that way, the same neighbour disappears. */
  const oldStyle = { ...{ voicemail: { email: false, socket: true, sms: false, push: false } },
    forgot_password: { email: true, socket: false, sms: true, push: false } };
  is('P4.9 CONTROL the form-only body this replaced DOES erase it',
    checkSectionIsolation({
      stored: readNotificationSettings(stored),
      next: oldStyle,
      owns: ACCOUNT_PAGES.notifications.owns,
    }).erased,
    ['digest']);
}

{
  /* Switching SMS off deliberately blanks the phone number. Owned, and the
     merge must not restore the stored number underneath it. */
  const value = buildNotificationSettingsPayload({
    storedColumn: NESTED_NOTIFICATIONS,
    form: { missed: { email: true, socket: false, sms: false, push: false, phone: '' } },
  });
  is('P4.10 notifications: a blanked phone number stays blanked', value.missed.phone, '');
  ok('P4.11 notifications: and the channel really is off', value.missed.sms === false);
}

/* ---- /account/notifications, second save: settings.voicemail_notify ------ */

{
  /* The voicemail-email card writes one key of `settings`, rebased onto the
     record as it is now. Every one of the fourteen measured keys must come
     back exactly as it was. */
  const contract = ACCOUNT_PAGES.notificationsVoicemailEmail;
  is('P4v.1 voicemail email: writes the settings column', contract.column, 'settings');
  is('P4v.2 voicemail email: owns voicemail_notify and nothing else', contract.owns, ['voicemail_notify']);
  ok('P4v.3 voicemail email: Preferences does not own it',
    !ACCOUNT_PAGES.preferences.owns.includes('voicemail_notify'));
  ok('P4v.4 voicemail email: and it owns none of Preferences\' keys',
    ACCOUNT_PAGES.preferences.owns.every((key) => !contract.owns.includes(key)));

  const notify = { enabled: true, send_to: 'address', address: 'desk@example.com', content: 'text', attach_audio: false };
  const value = rebaseOwnedKeys(REAL_SETTINGS, { voicemail_notify: notify }, contract.owns);
  const report = checkSectionIsolation({ stored: REAL_SETTINGS, next: value, owns: contract.owns });
  is('P4v.5 voicemail email: erases nothing it does not own', report.erased, []);
  is('P4v.6 voicemail email: alters nothing it does not own', report.altered, []);
  ok('P4v.7 voicemail email: all fourteen keys survive',
    Object.keys(REAL_SETTINGS).every((key) => deepEqual(value[key], REAL_SETTINGS[key])));
  ok('P4v.8 voicemail email: the owned value landed', deepEqual(value.voicemail_notify, notify));

  /* And the other way round: a Preferences save made after this one carries
     the key through, because Preferences does not own it. */
  const withNotify = { ...clone(REAL_SETTINGS), voicemail_notify: notify };
  const prefsValue = rebaseOwnedKeys(withNotify, { recording: { automatic: { enabled: false } } },
    ACCOUNT_PAGES.preferences.owns);
  ok('P4v.9 voicemail email: a later Preferences save keeps it', deepEqual(prefsValue.voicemail_notify, notify));
  /* CONTROL: a body carrying only the card's key, checked against an owner
     list that does NOT include it, is refused - so P4v.5 is a fact about the
     contract and not about the checker passing everything. */
  is('P4v.10 CONTROL sending only the card key under Preferences\' list erases its keys',
    checkSectionIsolation({ stored: REAL_SETTINGS, next: { voicemail_notify: notify },
      owns: ACCOUNT_PAGES.preferences.owns }).erased, NOT_PREFERENCES);
}

/* ---- /account/greetings -------------------------------------------------- */

{
  const value = buildPersonalGreetingsPayload(clone(REAL_GREETINGS), clone(GREETINGS_FORM));
  const report = checkSectionIsolation({
    stored: REAL_GREETINGS,
    next: value,
    owns: ACCOUNT_PAGES.greetings.owns,
  });

  is('P5.1 greetings: erases nothing', report.erased, []);
  is('P5.2 greetings: the save is allowed', report.ok, true);
  ok('P5.3 greetings: every one of the six stored slots is still present',
    Object.keys(REAL_GREETINGS).every((key) => key in value));
  ok('P5.4 greetings: the owned change landed under the router name',
    value.welcome_greeting.enabled === false);
  ok('P5.5 greetings: and under the legacy name the 4,162 records carry',
    value.welcome.enabled === false);
}

{
  /* A slot nothing on this screen knows about. The real risk here is a seventh
     greeting added later by another screen. */
  const stored = { ...clone(REAL_GREETINGS), park_music: { enabled: true, value: 'park.wav' } };
  const value = buildPersonalGreetingsPayload(stored, clone(GREETINGS_FORM));
  is('P5.6 greetings: an unknown seventh slot is not erased',
    checkSectionIsolation({ stored, next: value, owns: ACCOUNT_PAGES.greetings.owns }).erased, []);
  ok('P5.7 greetings: and comes back intact', deepEqual(value.park_music, { enabled: true, value: 'park.wav' }));
}

/* ---- /account/security --------------------------------------------------- */

{
  /* This page writes nothing to the person's record. Its two actions are signing
     other sessions out and revoking a trusted device, each its own endpoint on
     its own table. Stated in the contract and asserted here so a future save
     added to that screen has to come past this test. */
  is('P6.1 security: writes nothing', ACCOUNT_PAGES.security.writes, null);
  is('P6.2 security: owns no column', ACCOUNT_PAGES.security.column, null);
  is('P6.3 security: owns no keys', ACCOUNT_PAGES.security.owns, []);
  /* CONTROL of the same shape: the others DO declare a write, so "null"
     here is a fact about this page and not about the contract being empty.
     Seven of eight since 5 Oct 2026: Notifications has a second save, for the
     voicemail-email card, on `settings.voicemail_notify`. */
  const writers = Object.values(ACCOUNT_PAGES).filter((page) => page.writes !== null);
  is('P6.4 CONTROL seven of the eight save contracts do declare a write', writers.length, 7);
}

/* ---- /admin-settings/authentication -------------------------------------- */

{
  /* Not the person's record — the company default template, whose top-level
     settings keys belong to ten different screens. The page saves through
     `saveCompanyDefaults` with `only: ['company_security']`, which re-reads the
     record and replaces just that key. The body it hands over is
     `{ ...savedSettings, company_security: next }`. */
  const companySettings = {
    company_security: { idle_timeout: { enabled: false }, allowed_domains: [] },
    company_holidays: { list: [{ name: 'Diwali', date: '2026-11-08' }] },
    company_policy: { recording: 'locked' },
    company_profile_fields: { fields: [{ id: 'employee_id', label: 'Employee ID' }] },
    cost_centres: [{ id: 'cc-1', name: 'Sales' }],
  };
  const next = {
    ...companySettings,
    company_security: {
      idle_timeout: { enabled: true, seconds: 1800 },
      allowed_domains: ['mycountrymobile.com'],
    },
  };
  const report = checkSectionIsolation({
    stored: companySettings,
    next,
    owns: ACCOUNT_PAGES.authentication.owns,
  });
  is('P7.1 authentication: erases no other company section', report.erased, []);
  is('P7.2 authentication: alters none either', report.altered, []);
  is('P7.3 authentication: the save is allowed', report.ok, true);
  ok('P7.4 authentication: the company profile-field definitions survive',
    deepEqual(next.company_profile_fields, companySettings.company_profile_fields));
  is('P7.5 authentication: it owns the security key and nothing else',
    ACCOUNT_PAGES.authentication.owns, ['company_security']);
}

/* ================================================================== */
/* THE NINE CATEGORIES, on the checker itself                         */
/* ================================================================== */

/* ------------------------------------------------------ 1. HAPPY PATH */

{
  const report = checkSectionIsolation({
    stored: { a: 1, b: 2 },
    next: { a: 9, b: 2 },
    owns: ['a'],
  });
  is('1.1 changing an owned key passes', report.ok, true);
  is('1.2 with nothing reported', [report.erased, report.altered, report.added], [[], [], []]);
  is('1.3 and no reason', report.reason, null);
}

/* ------------------------------------------------ 2. MISSING AND EMPTY */

{
  is('2.1 an omitted unowned key is erasure',
    checkSectionIsolation({ stored: { a: 1, b: 2 }, next: { a: 1 }, owns: ['a'] }).erased, ['b']);
  is('2.2 null is erasure',
    checkSectionIsolation({ stored: { b: 2 }, next: { b: null }, owns: [] }).erased, ['b']);
  is('2.3 an empty string is erasure',
    checkSectionIsolation({ stored: { b: 'x' }, next: { b: '' }, owns: [] }).erased, ['b']);
  is('2.4 an empty object is erasure',
    checkSectionIsolation({ stored: { b: { x: 1 } }, next: { b: {} }, owns: [] }).erased, ['b']);
  is('2.5 an empty array is erasure',
    checkSectionIsolation({ stored: { b: [1] }, next: { b: [] }, owns: [] }).erased, ['b']);
  ok('2.6 the refusal names the key',
    checkSectionIsolation({ stored: { b: 2 }, next: {}, owns: [] }).reason.includes('b'));
}

{
  /* A key that was already empty cannot be erased, so it must not be reported —
     otherwise every save on a sparse record fails for no reason. */
  is('2.7 an already-empty key is not an erasure',
    checkSectionIsolation({ stored: { b: '' }, next: {}, owns: [] }).erased, []);
  is('2.8 nor an already-absent one',
    checkSectionIsolation({ stored: {}, next: {}, owns: [] }).ok, true);
}

{
  /* `false` and `0` are values a person chose. Losing them is erasure. */
  is('2.9 false counts as content', hasContent(false), true);
  is('2.10 zero counts as content', hasContent(0), true);
  is('2.11 dropping a false is erasure',
    checkSectionIsolation({ stored: { b: false }, next: {}, owns: [] }).erased, ['b']);
}

/* ------------------------------------------------------ 3. MALFORMED */

{
  is('3.1 a column stored as JSON text is read',
    checkSectionIsolation({ stored: '{"a":1,"b":2}', next: { a: 1, b: 2 }, owns: ['a'] }).ok, true);
  is('3.2 and erasure is still caught through the text',
    checkSectionIsolation({ stored: '{"a":1,"b":2}', next: { a: 1 }, owns: ['a'] }).erased, ['b']);
  is('3.3 unparseable text reads as nothing stored',
    checkSectionIsolation({ stored: '{not json', next: {}, owns: [] }).ok, true);
}

{
  is('3.4 asObject on text', asObject('{"a":1}'), { a: 1 });
  is('3.5 asObject on an array is empty', asObject([1, 2]), {});
  is('3.6 asObject on a number is empty', asObject(7), {});
  is('3.7 asObject on JSON text holding an array is empty', asObject('[1,2]'), {});
}

/* ------------------------------------------- 4. SHAPE AND TYPE SURPRISES */

{
  is('4.1 key order is not an alteration',
    checkSectionIsolation({ stored: { b: { x: 1, y: 2 } }, next: { b: { y: 2, x: 1 } }, owns: [] }).altered, []);
  is('4.2 a nested change IS an alteration',
    checkSectionIsolation({ stored: { b: { x: 1 } }, next: { b: { x: 2 } }, owns: [] }).altered, ['b']);
  is('4.3 array order IS a change',
    checkSectionIsolation({ stored: { b: [1, 2] }, next: { b: [2, 1] }, owns: [] }).altered, ['b']);
}

{
  is('4.4 a new unowned key is reported as added, not as a failure',
    checkSectionIsolation({ stored: { a: 1 }, next: { a: 1, z: 9 }, owns: ['a'] }).added, ['z']);
  is('4.5 and the save still passes',
    checkSectionIsolation({ stored: { a: 1 }, next: { a: 1, z: 9 }, owns: ['a'] }).ok, true);
}

{
  /* A cycle cannot be sent as JSON anyway. It must be reported, not thrown. */
  const cyclic = { b: { x: 1 } };
  cyclic.b.self = cyclic.b;
  let threw = false;
  let result = null;
  try {
    result = checkSectionIsolation({ stored: { b: { x: 1 } }, next: cyclic, owns: [] });
  } catch {
    threw = true;
  }
  ok('4.6 a cyclic value does not throw inside a save', !threw);
  ok('4.7 it is reported as altered instead', result && result.altered.includes('b'));
}

/* ------------------------------------------------------- 5. BOUNDARY */

{
  is('5.1 owning everything permits anything',
    checkSectionIsolation({ stored: REAL_SETTINGS, next: {}, owns: Object.keys(REAL_SETTINGS) }).ok, true);
  is('5.2 owning nothing permits only an exact copy',
    checkSectionIsolation({ stored: REAL_SETTINGS, next: clone(REAL_SETTINGS), owns: [] }).ok, true);
  is('5.3 owning nothing and sending nothing is fourteen erasures',
    checkSectionIsolation({ stored: REAL_SETTINGS, next: {}, owns: [] }).erased.length, 14);
}

{
  is('5.4 the record check covers six columns', ERASABLE_RECORD_COLUMNS.length, 6);
  /* Seven pages, eight contracts: Notifications saves two columns. */
  is('5.5 the contract covers seven pages in eight contracts', Object.keys(ACCOUNT_PAGES).length, 8);
  is('5.5a and seven distinct page URLs',
    new Set(Object.values(ACCOUNT_PAGES).map((page) => page.url)).size, 7);
  ok('5.6 every page declares a URL',
    Object.values(ACCOUNT_PAGES).every((page) => typeof page.url === 'string' && page.url.startsWith('/')));
}

/* ---------------------------------------------------- 6. IDEMPOTENCY */

{
  const stored = clone(REAL_SETTINGS);
  const once = buildPreferencesPayload(stored, clone(PREFERENCES_FORM));
  const twice = buildPreferencesPayload(clone(once), clone(PREFERENCES_FORM));
  is('6.1 saving preferences twice produces the same column', once, twice);
  is('6.2 and the second save still erases nothing',
    checkSectionIsolation({ stored: once, next: twice, owns: ACCOUNT_PAGES.preferences.owns }).erased, []);
}

{
  const once = buildPersonalGreetingsPayload(clone(REAL_GREETINGS), clone(GREETINGS_FORM));
  const twice = buildPersonalGreetingsPayload(clone(once), clone(GREETINGS_FORM));
  is('6.3 saving greetings twice produces the same column', once, twice);
}

{
  const once = buildNotificationSettingsPayload({
    storedColumn: NESTED_NOTIFICATIONS,
    form: { voicemail: { email: false, socket: true, sms: false, push: false } },
  });
  const twice = buildNotificationSettingsPayload({
    storedColumn: once,
    form: { voicemail: { email: false, socket: true, sms: false, push: false } },
  });
  is('6.4 the nested-to-flat migration is idempotent', once, twice);
  ok('6.5 and the second pass is still flat', twice.notification_settings === undefined);
}

{
  const stored = clone(REAL_SETTINGS);
  checkSectionIsolation({ stored, next: {}, owns: [] });
  checkSectionIsolation({ stored, next: {}, owns: [] });
  is('6.6 checking does not modify what it was given', stored, REAL_SETTINGS);
}

/* --------------------------------------- 7. STALE AND CONCURRENT SAVE */

/* The failure nothing above catches. The record loaded ten minutes ago; since
   then the person set a PIN on their handset, or an admin turned on their
   international calling, or a second tab saved. Every builder on these screens
   starts from `{ ...storedSettings }` — the STALE copy — so Save writes the old
   value back over the new one. Nothing is deleted, so no erasure check fires,
   and the person's change has silently gone. */

{
  const atLoad = clone(REAL_SETTINGS);
  const now = clone(REAL_SETTINGS);
  now.international_calling = { enabled: false, countries: [] };   // an admin
  now.voicemail_pin = { ...now.voicemail_pin, value: '999111' };   // the handset

  const report = staleKeys({
    loadedValue: atLoad,
    freshValue: now,
    owns: ACCOUNT_PAGES.preferences.owns,
  });
  is('7.1 a change under an open screen is detected', report.stale, true);
  is('7.2 only the unowned change is reported', report.changedElsewhere, ['international_calling']);
  ok('7.3 the owned key the person is editing is NOT reported as somebody else',
    !report.changedElsewhere.includes('voicemail_pin'));
}

{
  const atLoad = clone(REAL_SETTINGS);
  const now = clone(REAL_SETTINGS);
  is('7.4 an untouched record is not stale',
    staleKeys({ loadedValue: atLoad, freshValue: now, owns: [] }).stale, false);
}

{
  /* THE FIX. Build from the stale record as the screens do, then rebase the
     owned keys onto the fresh one before sending. */
  const atLoad = clone(REAL_SETTINGS);
  const fresh = clone(REAL_SETTINGS);
  fresh.international_calling = { enabled: false, countries: [] };

  const stale = buildPreferencesPayload(atLoad, clone(PREFERENCES_FORM));
  ok('7.5 WITHOUT the rebase the admin change is rolled back',
    stale.international_calling.enabled === true);

  const rebased = rebaseOwnedKeys(fresh, stale, ACCOUNT_PAGES.preferences.owns);
  ok('7.6 WITH the rebase the admin change survives',
    rebased.international_calling.enabled === false);
  ok('7.7 and the person\'s own edit is still applied',
    rebased.recording.automatic.enabled === false);
  is('7.8 and nothing is erased by the rebase',
    checkSectionIsolation({ stored: fresh, next: rebased, owns: ACCOUNT_PAGES.preferences.owns }).erased, []);
}

{
  /* Two screens open at once on the same column: Preferences and the PIN
     action. Each rebases onto the other's result and neither undoes the other. */
  const start = clone(REAL_SETTINGS);
  const pinSave = { ...clone(start), voicemail_pin: { ...start.voicemail_pin, value: '246813' } };
  const prefsFromStale = buildPreferencesPayload(clone(start), clone(PREFERENCES_FORM));
  const merged = rebaseOwnedKeys(pinSave, prefsFromStale, [
    'ai_call_monitoring', 'display_number', 'group', 'operational_hours',
    'recording', 'role', 'transcription',
  ]);
  ok('7.9 the PIN saved by the other tab survives the Preferences save',
    merged.voicemail_pin.value === '246813');
  ok('7.10 and the Preferences edit landed too', merged.recording.automatic.enabled === false);
}

{
  /* A key the screen owns but did not send must be LEFT as the fresh record has
     it, never deleted. "I own this and said nothing" is not "delete it", and
     that distinction is the whole bug. */
  const fresh = { a: 1, b: 2, c: 3 };
  is('7.11 an owned key not sent is kept from the fresh record',
    rebaseOwnedKeys(fresh, { b: 9 }, ['a', 'b']), { a: 1, b: 9, c: 3 });
  is('7.12 an owned key sent as empty IS applied, because that is a real choice',
    rebaseOwnedKeys(fresh, { a: '' }, ['a']), { a: '', b: 2, c: 3 });
}

{
  /* A key that appeared on the record while the screen was open — a new section
     written by something else — must survive. */
  const atLoad = { a: 1 };
  const fresh = { a: 1, brandNew: { x: 1 } };
  const proposal = { a: 2 };
  is('7.13 a key created while the screen was open is detected',
    staleKeys({ loadedValue: atLoad, freshValue: fresh, owns: ['a'] }).changedElsewhere, ['brandNew']);
  is('7.14 and survives the rebase',
    rebaseOwnedKeys(fresh, proposal, ['a']), { a: 2, brandNew: { x: 1 } });
}

{
  /* The rebase must not resurrect a key the fresh record no longer has. */
  const fresh = { a: 1 };
  is('7.15 a key deleted elsewhere is not brought back',
    rebaseOwnedKeys(fresh, { a: 2, gone: 'zombie' }, ['a']), { a: 2 });
}

{
  /* The same on the other columns. */
  const atLoad = clone(REAL_CALL_FORWARDING);
  const fresh = { ...clone(REAL_CALL_FORWARDING), status: 'on_break' };
  const written = { forward_calls: { enabled: true }, dnd: true };
  const stale = mergeCallForwarding(atLoad, written);
  ok('7.16 WITHOUT the rebase a presence change is rolled back', stale.status === 'online');
  is('7.17 WITH it the presence survives',
    rebaseOwnedKeys(fresh, stale, ACCOUNT_PAGES.phone.owns).status, 'on_break');
}

{
  const atLoad = clone(REAL_GREETINGS);
  const fresh = { ...clone(REAL_GREETINGS), park_music: { enabled: true, value: 'park.wav' } };
  const stale = buildPersonalGreetingsPayload(atLoad, clone(GREETINGS_FORM));
  is('7.18 greetings: a slot added elsewhere survives the rebase',
    rebaseOwnedKeys(fresh, stale, ACCOUNT_PAGES.greetings.owns).park_music,
    { enabled: true, value: 'park.wav' });
}

{
  /* Rebasing twice must be the same as rebasing once — a retry after a failed
     request must not compound. */
  const fresh = clone(REAL_SETTINGS);
  const proposal = buildPreferencesPayload(clone(REAL_SETTINGS), clone(PREFERENCES_FORM));
  const once = rebaseOwnedKeys(fresh, proposal, ACCOUNT_PAGES.preferences.owns);
  const twice = rebaseOwnedKeys(once, proposal, ACCOUNT_PAGES.preferences.owns);
  is('7.19 rebasing is idempotent', once, twice);
}

{
  /* The company record already does this, which is why authentication is the
     one page with no stale problem: saveCompanyDefaults re-reads and replaces
     only the named key. This asserts the equivalence, so the two halves of the
     platform cannot drift. */
  const freshCompany = {
    company_security: { idle_timeout: { enabled: false } },
    company_holidays: { list: ['added while the screen was open'] },
  };
  const proposalFromStale = {
    company_security: { idle_timeout: { enabled: true, seconds: 1800 } },
    company_holidays: { list: [] },
  };
  is('7.20 rebaseOwnedKeys behaves as saveCompanyDefaults `only` does',
    rebaseOwnedKeys(freshCompany, proposalFromStale, ['company_security']),
    {
      company_security: { idle_timeout: { enabled: true, seconds: 1800 } },
      company_holidays: { list: ['added while the screen was open'] },
    });
}

/* ------------------------------------- 8. FAILURE AND RECOVERY */

{
  /* The failure this whole lane exists for, reproduced with the real builder:
     a payload assembled from the form alone rather than from the record. */
  const formOnly = {
    role: PREFERENCES_FORM.role,
    group: PREFERENCES_FORM.group,
    recording: PREFERENCES_FORM.recording,
    voicemail_pin: PREFERENCES_FORM.voicemail_pin,
    display_number: PREFERENCES_FORM.display_number,
    operational_hours: PREFERENCES_FORM.operational_hours,
  };
  const report = checkSectionIsolation({
    stored: REAL_SETTINGS,
    next: formOnly,
    owns: ACCOUNT_PAGES.preferences.owns,
  });
  is('8.1 a form-only payload is refused', report.ok, false);
  is('8.2 and names all six keys it would have deleted', report.erased, NOT_PREFERENCES);
  ok('8.3 the refusal says nothing was sent', report.reason.includes('Nothing was sent'));
  ok('8.4 and says nothing was altered', report.reason.includes('nothing on the account was altered'));
}

{
  /* Recovery: the same form, through the real builder, passes. Same check, same
     inputs, one difference — so the refusal above was about the payload. */
  const proper = buildPreferencesPayload(clone(REAL_SETTINGS), clone(PREFERENCES_FORM));
  is('8.5 the real builder passes the same check',
    checkSectionIsolation({ stored: REAL_SETTINGS, next: proper, owns: ACCOUNT_PAGES.preferences.owns }).ok,
    true);
}

{
  /* The historic loss, reproduced: a full-record write that omits `greetings`.
     This is the save that erased people's voicemail greetings. */
  const careless = {
    first_name: 'Asha',
    last_name: 'Rao',
    settings: REAL_SETTINGS,
    uuid: 'u-real-1',
  };
  const report = checkRecordIsolation({
    loaded: REAL_RECORD,
    payload: careless,
    owns: ['profile'],
  });
  is('8.6 the historic greeting-erasing write is refused', report.ok, false);
  is('8.7 and every column it would have cleared is named',
    report.erased, ['site_uuid', 'caller_id', 'greetings', 'call_forwarding']);
  ok('8.8 including the greetings that were actually lost', report.erased.includes('greetings'));
}

{
  /* Recovery from a partial record: the API returns some columns at the top
     level and some under user_info. A payload built from only one of those two
     places clears the other. */
  const splitRecord = {
    uuid: 'u-2',
    user_info: { uuid: 'u-2', site_uuid: 'site-2', caller_id: '+441111111111', profile: 'a.png' },
    settings: REAL_SETTINGS,
    greetings: REAL_GREETINGS,
    call_forwarding: REAL_CALL_FORWARDING,
  };
  const payload = buildProfileUpdatePayload({
    userInfoData: splitRecord,
    basic: { first_name: 'B' },
  });
  is('8.9 a record split across both places is carried through whole',
    checkRecordIsolation({ loaded: splitRecord, payload, owns: ACCOUNT_PAGES.profile.owns }).erased, []);
  ok('8.10 the site read from user_info survives', payload.site_uuid === 'site-2');
  ok('8.11 the caller ID read from user_info survives', payload.caller_id === '+441111111111');
}

{
  /* A first-day person, with an empty record. Nothing to erase, and a save must
     not be blocked because a record is sparse. */
  const newPerson = { uuid: 'u-new', user_info: { uuid: 'u-new', first_name: 'New' } };
  const payload = buildProfileUpdatePayload({ userInfoData: newPerson, basic: { first_name: 'New' } });
  is('8.12 a brand-new person saves cleanly',
    checkRecordIsolation({ loaded: newPerson, payload, owns: ACCOUNT_PAGES.profile.owns }).ok, true);
  is('8.13 with nothing reported',
    checkRecordIsolation({ loaded: newPerson, payload, owns: ACCOUNT_PAGES.profile.owns }).erased, []);
}

{
  /* Recovery after a refusal must be possible without a reload: the check is
     pure, so re-running it on a corrected payload passes. */
  const bad = { a: 1 };
  const stored = { a: 1, b: 2 };
  is('8.14 refused once', checkSectionIsolation({ stored, next: bad, owns: ['a'] }).ok, false);
  is('8.15 and passes once corrected',
    checkSectionIsolation({ stored, next: { a: 1, b: 2 }, owns: ['a'] }).ok, true);
  is('8.16 the refusal left the stored record untouched', stored, { a: 1, b: 2 });
}

/* ------------------------------------------------------ 9. CONTROLS */

/* A zero proves nothing until the same search finds a control of the same
   SHAPE. Each control below is the same call as the claim it backs, differing
   only in the one thing being claimed. */

{
  /* Control for every "erases nothing" above: the identical checker, given a
     payload that DOES erase, reports it. So the empty lists are findings about
     the builders, not a checker that never fires. */
  const holed = buildPreferencesPayload(clone(REAL_SETTINGS), clone(PREFERENCES_FORM));
  delete holed.international_calling;
  is('9.1 CONTROL the same check on the same builder output, one key removed, fires',
    checkSectionIsolation({ stored: REAL_SETTINGS, next: holed, owns: ACCOUNT_PAGES.preferences.owns }).erased,
    ['international_calling']);
}

{
  const holed = buildPersonalGreetingsPayload(clone(REAL_GREETINGS), clone(GREETINGS_FORM));
  delete holed.voicemail;
  is('9.2 CONTROL the greetings check fires when a slot is removed',
    checkSectionIsolation({ stored: REAL_GREETINGS, next: holed, owns: ['ring_tone', 'hold', 'welcome', 'on_hold_music', 'welcome_greeting'] }).erased,
    ['voicemail']);
}

{
  const holed = mergeCallForwarding(clone(REAL_CALL_FORWARDING), { forward_calls: { enabled: true } });
  delete holed.status;
  is('9.3 CONTROL the phone check fires when the presence is removed',
    checkSectionIsolation({ stored: REAL_CALL_FORWARDING, next: holed, owns: ACCOUNT_PAGES.phone.owns }).erased,
    ['status']);
}

{
  const payload = buildProfileUpdatePayload({ userInfoData: clone(REAL_RECORD), basic: { first_name: 'A' } });
  delete payload.greetings;
  is('9.4 CONTROL the record check fires when a column is removed',
    checkRecordIsolation({ loaded: REAL_RECORD, payload, owns: ACCOUNT_PAGES.profile.owns }).erased,
    ['greetings']);
}

{
  /* Control for the ownership lists: they must actually be consulted. Same
     inputs, empty owns list, and every changed key is reported instead. */
  const value = buildPreferencesPayload(clone(REAL_SETTINGS), clone(PREFERENCES_FORM));
  const withOwnership = checkSectionIsolation({ stored: REAL_SETTINGS, next: value, owns: ACCOUNT_PAGES.preferences.owns });
  const withoutOwnership = checkSectionIsolation({ stored: REAL_SETTINGS, next: value, owns: [] });
  is('9.5 CONTROL with ownership, nothing is reported', withOwnership.altered, []);
  ok('9.6 CONTROL without it, the owned changes are reported',
    withoutOwnership.altered.length > 0);
  ok('9.7 CONTROL and they are exactly the keys the page owns',
    withoutOwnership.altered.every((key) => ACCOUNT_PAGES.preferences.owns.includes(key)));
}

{
  /* Control for the fourteen-key fixture: it really does carry fourteen, so
     "all fourteen survived" is not a claim about a fixture with three. */
  is('9.8 CONTROL the settings fixture carries fourteen keys', Object.keys(REAL_SETTINGS).length, 14);
  is('9.9 CONTROL six of them are not owned by any account page', NOT_PREFERENCES.length, 6);
  ok('9.10 CONTROL and none of those six is in the Preferences ownership list',
    NOT_PREFERENCES.every((key) => !ACCOUNT_PAGES.preferences.owns.includes(key)));
  ok('9.11 CONTROL the eight owned keys are all genuinely in the fixture',
    ACCOUNT_PAGES.preferences.owns.every((key) => key in REAL_SETTINGS));
}

{
  /* Control for deepEqual, since every "altered: []" rests on it. */
  is('9.12 CONTROL deepEqual says equal things are equal', deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }), true);
  is('9.13 CONTROL and different things different', deepEqual({ a: 1 }, { a: 2 }), false);
  is('9.14 CONTROL undefined and missing are the same to it', deepEqual({ a: undefined }, {}), true);
}

{
  /* Control for staleKeys: it must genuinely compare, not always return empty. */
  const a = { x: 1, y: 2 };
  is('9.15 CONTROL identical records are not stale', staleKeys({ loadedValue: a, freshValue: { ...a }, owns: [] }).stale, false);
  is('9.16 CONTROL a changed record is', staleKeys({ loadedValue: a, freshValue: { x: 1, y: 3 }, owns: [] }).changedElsewhere, ['y']);
}

{
  /* Control for the per-page ownership lists being distinct — if they were all
     the same list, every page would pass every test for the wrong reason. */
  const lists = ['preferences', 'phone', 'notifications', 'greetings'].map(
    (id) => ACCOUNT_PAGES[id].owns.join(','),
  );
  is('9.17 CONTROL the four writing pages own four different lists', new Set(lists).size, 4);
  const columns = ['preferences', 'phone', 'notifications', 'greetings'].map((id) => ACCOUNT_PAGES[id].column);
  is('9.18 CONTROL and four different columns', new Set(columns).size, 4);
}

console.log(`account-section-isolation: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
