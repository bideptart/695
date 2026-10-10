/* MA-5 and MA-1: two tabs, two edits, and both of them surviving.
 *
 * -----------------------------------------------------------------------------
 * THE TEST THAT MATTERS, AND ITS CONTROL
 *
 * The acceptance test from the build plan is "two tabs edit different fields of
 * one person; both survive", and its control is "today the second overwrites
 * the first". Both are run below, as §7, against the SAME fixture:
 *
 *   §7.1  the pre-fix path — spread the column as it was loaded, change my own
 *         key, send — and assert the other tab's change is GONE. If this ever
 *         starts passing, the fault has been fixed somewhere else and this
 *         whole module is no longer load-bearing; a green control is a finding.
 *   §7.2  the same two tabs through planColumnSave, both surviving.
 *
 * A test that only ran §7.2 would pass just as happily against a function that
 * returned the fresh record untouched.
 *
 * -----------------------------------------------------------------------------
 * FIXTURES ARE REAL SHAPES, MEASURED ON 104.194.8.181
 *
 * `users.settings` top-level keys and the rows carrying each, 20 Sep 2026,
 * 4,185 rows: role 4165 · group 4165 · recording 4165 · voicemail_pin 4165 ·
 * display_number 4165 · operational_hours 4165 · ai_call_monitoring 50 ·
 * transcription 45 · international_calling 11 · away 1 · ringtone 1 ·
 * vm_setting 1 · profile_fields 1 · scim_external_id 1.
 *
 * The version fixtures are the other measurement: `/api/user/info` on 181 does
 * NOT return `updated_at` (its `User.findOne` attributes list, read 21 Sep 2026,
 * names 22 columns and that is not one of them). So §3 asserts BOTH shapes — a
 * record without a version and a record with one — because today's live build is
 * the first and the patched build is the second, and the same code has to be
 * right on both.
 *
 * CATEGORIES: 1 happy · 2 missing and empty · 3 malformed · 4 shape and type ·
 * 5 boundary · 6 idempotency · 7 STALE AND CONCURRENT · 8 failure and recovery ·
 * 9 controls.
 */

const {
  BOOLEAN_KEYS,
  CONFLICT_GAVE_UP_MESSAGE,
  CONFLICT_RETRY_LIMIT,
  CHANGED_ELSEWHERE_MESSAGE,
  FIELD_LABELS,
  OVERWROTE_MESSAGE,
  RECORD_VERSION_KEYS,
  SET_PATHS,
  VERSION_CAPABILITY_KEY,
  conflictVersionFrom,
  decideRetry,
  editedOwnedKeys,
  isUnsupportedVersionField,
  isVersionConflict,
  labelForKey,
  listInWords,
  meaningEqual,
  mergeSet,
  normaliseForCompare,
  planColumnSave,
  readRecordVersion,
  sendableRecordVersion,
  serverSupportsVersions,
} = require('./account-concurrency.build.cjs');

const {
  checkPersonScope,
  myUuidFrom,
  NOT_YOUR_RECORD_REASON,
  PERSON_KEYS,
} = require('./account-person-scope.build.cjs');

const { ACCOUNT_PAGES } = require('./account-section-isolation.build.cjs');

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

/* All fourteen measured keys. The eight rare ones are what a rebase written
   from memory would drop. */
const SETTINGS = () => ({
  role: { label: 'AGENT' },
  group: ['sales'],
  recording: { value: 'all' },
  voicemail_pin: { value: '4821' },
  display_number: { value: '+441234567890' },
  operational_hours: { value: 'company' },
  ai_call_monitoring: { value: false },
  transcription: { value: true },
  international_calling: { value: false },
  away: { value: 'off' },
  ringtone: { value: 'classic' },
  vm_setting: { value: 'email' },
  profile_fields: { employee_id: 'E-4102' },
  scim_external_id: 'okta-9f2b1c',
});

const PREFS_OWNS = ACCOUNT_PAGES.preferences.owns;
const NOTIF_OWNS = ACCOUNT_PAGES.notifications.owns;

/* Preferences' real payload shape: it spreads the whole stored column and then
   sets its own eight keys. That spread is the fault this module exists for. */
const preferencesPayloadTheOldWay = (storedAtLoadTime, edit) => ({
  ...storedAtLoadTime,
  ...edit,
});

/* ---- 1 · Happy path ------------------------------------------------------ */

{
  const loaded = SETTINGS();
  const fresh = SETTINGS();
  const proposed = { ...fresh, transcription: { value: false } };
  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: PREFS_OWNS });

  is('1.1 nothing moved underneath', plan.changedElsewhere, []);
  is('1.2 rebased is false when nothing moved', plan.rebased, false);
  is('1.3 the owned edit is carried', plan.value.transcription, { value: false });
  is('1.4 every one of the fourteen keys survives', Object.keys(plan.value).sort(), Object.keys(SETTINGS()).sort());
  is('1.5 a rare key nobody owns is untouched', plan.value.scim_external_id, 'okta-9f2b1c');
  is('1.6 and the one edited key is named', plan.edited, ['transcription']);
}

{
  /* editedOwnedKeys on its own: owning is not editing. */
  const loaded = SETTINGS();
  const spread = { ...loaded, transcription: { value: false } };
  is('1.7 a spread proposal names only the key that differs', editedOwnedKeys(loaded, spread, PREFS_OWNS), ['transcription']);
  is('1.8 an untouched spread names nothing', editedOwnedKeys(loaded, { ...loaded }, PREFS_OWNS), []);
  is('1.9 a key outside the owned list is never named', editedOwnedKeys(loaded, { ...loaded, international_calling: { value: true } }, PREFS_OWNS), []);
  is('1.10 a key the proposal leaves out is not an edit', editedOwnedKeys(loaded, {}, PREFS_OWNS), []);
  is('1.11 key order alone is not an edit', editedOwnedKeys({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }, ['a']), []);
}

/* ---- 2 · Missing and empty ----------------------------------------------- */

{
  is('2.1 no fresh record at all yields the owned keys only', planColumnSave({ loadedValue: null, freshValue: null, proposedValue: { transcription: { value: true } }, owns: PREFS_OWNS }).value, { transcription: { value: true } });
  is('2.2 an empty proposal changes nothing', planColumnSave({ loadedValue: SETTINGS(), freshValue: SETTINGS(), proposedValue: {}, owns: PREFS_OWNS }).value, SETTINGS());
  is('2.3 and reports itself as no change', planColumnSave({ loadedValue: SETTINGS(), freshValue: SETTINGS(), proposedValue: {}, owns: PREFS_OWNS }).noChange, true);
  is('2.4 no owned list means the fresh record goes back whole', planColumnSave({ loadedValue: SETTINGS(), freshValue: SETTINGS(), proposedValue: { anything: 1 }, owns: [] }).value, SETTINGS());
}

/* ---- 3 · Malformed, and the version that is not there yet ---------------- */

{
  /* Today's live build. /api/user/info on 181 returns no updated_at. */
  is('3.1 a record with no version reads as null', readRecordVersion({ uuid: 'u1', user_info: { uuid: 'u1' } }), null);
  is('3.2 null and empty string are both "no version"', readRecordVersion({ updated_at: null, profile_version: '' }), null);

  /* The patched build. */
  is('3.3 updated_at at the top level is found', readRecordVersion({ updated_at: '2026-09-21T09:00:00Z' }), '2026-09-21T09:00:00Z');
  is('3.4 and inside user_info', readRecordVersion({ user_info: { updated_at: '2026-09-21T09:00:00Z' } }), '2026-09-21T09:00:00Z');
  is('3.5 profile_version wins over updated_at', readRecordVersion({ updated_at: '2026-09-21T09:00:00Z', profile_version: 7 }), '7');
  is('3.6 a number version becomes text', readRecordVersion({ profile_version: 0 }), '0');
  is('3.7 a string record is not a record', readRecordVersion('nonsense'), null);

  /* Encoded columns. `settings` arrives as text on some rows. */
  const plan = planColumnSave({ loadedValue: JSON.stringify(SETTINGS()), freshValue: JSON.stringify(SETTINGS()), proposedValue: { away: { value: 'on' } }, owns: ['away'] });
  is('3.8 a JSON-text column is parsed on both sides', plan.value.scim_external_id, 'okta-9f2b1c');
  is('3.9 and the edit lands', plan.value.away, { value: 'on' });
  const broken = planColumnSave({ loadedValue: '{not json', freshValue: '{not json', proposedValue: { away: 1 }, owns: ['away'] });
  is('3.10 unparseable text is an empty record, not a throw', broken.value, { away: 1 });
}

/* ---- 4 · Shape and type -------------------------------------------------- */

{
  is('4.1 an array column is not an object', planColumnSave({ loadedValue: [1, 2], freshValue: [1, 2], proposedValue: { a: 1 }, owns: ['a'] }).value, { a: 1 });
  is('4.2 false is a value and is kept', planColumnSave({ loadedValue: { x: true }, freshValue: { x: false }, proposedValue: {}, owns: [] }).value, { x: false });
  is('4.3 and is reported as moved', planColumnSave({ loadedValue: { x: true }, freshValue: { x: false }, proposedValue: {}, owns: [] }).changedElsewhere, ['x']);
  is('4.4 key order is not a change', planColumnSave({ loadedValue: { a: 1, b: 2 }, freshValue: { b: 2, a: 1 }, proposedValue: {}, owns: [] }).changedElsewhere, []);
}

/* ---- 5 · Boundary -------------------------------------------------------- */

{
  is('5.1 one retry, and only one', CONFLICT_RETRY_LIMIT, 1);
  /* The whole decision, not just `retry`: MA-5-c added dropVersion and reread,
     and a 409 must keep its version and DO re-read. */
  is('5.2 first refusal retries, keeps the version, re-reads', decideRetry({ response: { status: 409 } }, 1), { retry: true, message: null, dropVersion: false, reread: true });
  is('5.3 second refusal gives up with a sentence', decideRetry({ response: { status: 409 } }, 2), { retry: false, message: CONFLICT_GAVE_UP_MESSAGE, dropVersion: false, reread: false });
  is('5.4 a key the screen owns and did not send is left as the server has it', planColumnSave({ loadedValue: { a: 1 }, freshValue: { a: 9 }, proposedValue: {}, owns: ['a'] }).value, { a: 9 });
}

/* ---- 6 · Idempotency ----------------------------------------------------- */

{
  const run = () => planColumnSave({ loadedValue: SETTINGS(), freshValue: SETTINGS(), proposedValue: { away: { value: 'on' } }, owns: ['away'] }).value;
  is('6.1 planning twice gives the same answer', run(), run());
  const once = run();
  const twice = planColumnSave({ loadedValue: SETTINGS(), freshValue: once, proposedValue: { away: { value: 'on' } }, owns: ['away'] }).value;
  is('6.2 replanning on its own output changes nothing', twice, once);
}

/* ---- 7 · STALE AND CONCURRENT — the acceptance test and its control ------ */

{
  /* One person, two tabs. Both opened when the column looked like SETTINGS().
     Tab A turns transcription off. Tab B, a minute earlier, set a voicemail
     PIN — both are keys Preferences owns, and they are DIFFERENT fields.

     The column as it stands on the server after tab B saved: */
  const loadedByBothTabs = SETTINGS();
  const afterTabBSaved = { ...SETTINGS(), voicemail_pin: { value: '9137' } };

  /* §7.1 THE CONTROL: the path as it was before this module. Tab A spreads the
     column it loaded a minute ago and posts that. */
  const oldWay = preferencesPayloadTheOldWay(loadedByBothTabs, { transcription: { value: false } });
  is('7.1 CONTROL the pre-fix path puts the old PIN back — tab B is lost', oldWay.voicemail_pin, { value: '4821' });
  ok('7.2 CONTROL and the fixture really did differ, or 7.1 proves nothing', afterTabBSaved.voicemail_pin.value !== loadedByBothTabs.voicemail_pin.value);

  /* §7.3 THE FIX: the same tab A, through the re-read and the rebase. */
  const plan = planColumnSave({
    loadedValue: loadedByBothTabs,
    freshValue: afterTabBSaved,
    proposedValue: oldWay,
    owns: PREFS_OWNS,
  });
  is('7.3 tab A\'s own edit survives', plan.value.transcription, { value: false });
  is('7.4 and so does tab B\'s, although BOTH keys belong to this one screen', plan.value.voicemail_pin, { value: '9137' });

  /* This is the row that makes 7.4 work, and it is the whole correction: only
     the key the person actually moved is taken from the form. Owning a key and
     having edited it are different things, and the payload builder's spread
     means the proposal carries all eight owned keys either way. */
  is('7.5 only the key that actually changed is taken from the form', plan.edited, ['transcription']);

  /* voicemail_pin is a key Preferences OWNS, so it is the person racing
     themselves rather than a third party; changedElsewhere deliberately stays
     quiet about it. The sentence is for somebody else's change. */
  is('7.6 an owned key racing itself is not reported as somebody else', plan.changedElsewhere, []);

  /* And the honest limit: two tabs on the SAME key cannot both survive. */
  const sameKey = planColumnSave({
    loadedValue: loadedByBothTabs,
    freshValue: { ...SETTINGS(), transcription: { value: 'tabB' } },
    proposedValue: oldWay,
    owns: PREFS_OWNS,
  });
  is('7.7 two tabs on one key: the last writer wins, and that is the limit', sameKey.value.transcription, { value: false });
}

{
  /* The other half: a key this screen does NOT own moving underneath. An admin
     turned international calling on while Preferences sat open. */
  const loaded = SETTINGS();
  const fresh = { ...SETTINGS(), international_calling: { value: true } };
  const proposed = preferencesPayloadTheOldWay(loaded, { transcription: { value: false } });
  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: PREFS_OWNS });

  is('7.8 the admin\'s change survives the person\'s save', plan.value.international_calling, { value: true });
  is('7.9 and the person is told what moved', plan.changedElsewhere, ['international_calling']);
  is('7.10 rebased says so', plan.rebased, true);
  ok('7.11 the sentence names the field in plain words', CHANGED_ELSEWHERE_MESSAGE(plan.changedElsewhere).includes('international calling'));
  ok('7.12 and says both were kept where possible', CHANGED_ELSEWHERE_MESSAGE(plan.changedElsewhere).includes('we kept both where we could'));

  /* CONTROL: the pre-fix path for the same race. */
  is('7.13 CONTROL the pre-fix path would have switched it back off', proposed.international_calling, { value: false });
}

{
  /* Notifications, the MA-1 page, with its own four keys. A preference set on
     a phone while the tab was open must not be undone by pressing Save. */
  const loaded = { voicemail: { email: true }, missed: { email: false }, sms: { email: false }, forgot_password: { email: true } };
  const fresh = { ...loaded, missed: { email: true } };
  const proposed = { ...loaded, sms: { email: true } };
  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: NOTIF_OWNS });

  is('7.14 CONTROL the pre-fix payload carries the stale missed-call setting', proposed.missed, { email: false });
  is('7.15 the fresh missed-call setting wins for a key the screen owns and did not change', plan.value.missed, { email: true });
  is('7.16 and this screen\'s own edit lands', plan.value.sms, { email: true });
  is('7.17 only the one key the person moved is taken from the form', plan.edited, ['sms']);
}

/* ---- 8 · Failure and recovery -------------------------------------------- */

{
  is('8.1 409 is a conflict', isVersionConflict({ response: { status: 409 } }), true);
  is('8.2 a bare status is read too', isVersionConflict({ status: 409 }), true);
  is('8.3 400 is not', isVersionConflict({ response: { status: 400 } }), false);
  is('8.4 500 is not', isVersionConflict({ response: { status: 500 } }), false);
  is('8.5 a network error with no status is not', isVersionConflict(new Error('network')), false);
  is('8.6 a non-conflict is handed back untouched', decideRetry({ response: { status: 500 } }, 1), { retry: false, message: null, dropVersion: false, reread: false });

  is('8.7 the server\'s version rides back on its 409', conflictVersionFrom({ response: { status: 409, data: { data: { result: { updated_at: '2026-09-21T10:00:00Z' } } } } }), '2026-09-21T10:00:00Z');
  is('8.8 a flatter envelope is read too', conflictVersionFrom({ response: { status: 409, data: { profile_version: 12 } } }), '12');
  is('8.9 a 409 with no version is null, not a throw', conflictVersionFrom({ response: { status: 409, data: {} } }), null);
}

/* ---- MA-1 · whose record is this ----------------------------------------- */

{
  const me = 'aaaa-1111';
  const record = { uuid: me, user_info: { uuid: me } };

  is('MA-1.1 my uuid is found on the record', myUuidFrom(record), me);
  is('MA-1.2 and inside user_info alone', myUuidFrom({ user_info: { uuid: me } }), me);

  /* The real notifications body: key and value, no person anywhere. */
  is('MA-1.3 the notifications body has no person in it and passes', checkPersonScope({ payload: { key: 'notification_settings', value: { voicemail: { email: true } } }, myUuid: me }).ok, true);

  /* The test pair the brief asks for. */
  is('MA-1.4 own id in the body is allowed', checkPersonScope({ payload: { uuid: me, key: 'notification_settings' }, myUuid: me }).ok, true);
  const other = checkPersonScope({ payload: { uuid: 'bbbb-2222', key: 'notification_settings' }, myUuid: me });
  is('MA-1.5 another person\'s id is refused', other.ok, false);
  is('MA-1.6 and the offending key is named', other.key, 'uuid');
  is('MA-1.7 with the sentence that names it', other.reason, NOT_YOUR_RECORD_REASON('uuid'));

  is('MA-1.8 every spelling of "a person" is checked', checkPersonScope({ payload: { user_uuid: 'bbbb-2222' }, myUuid: me }).key, 'user_uuid');
  is('MA-1.9 an empty value is not somebody else', checkPersonScope({ payload: { user_uuid: '' }, myUuid: me }).ok, true);
  is('MA-1.10 not knowing who I am refuses any named person', checkPersonScope({ payload: { uuid: 'bbbb-2222' }, myUuid: '' }).ok, false);
  is('MA-1.11 a person id nested in a column is stored data, not routing', checkPersonScope({ payload: { key: 'settings', value: { scim_external_id: 'bbbb-2222' } }, myUuid: me }).ok, true);
}

/* ---- 9 · Controls -------------------------------------------------------- */

{
  /* planColumnSave must genuinely compare, not always report nothing moved. */
  is('9.1 CONTROL identical records report nothing moved', planColumnSave({ loadedValue: { a: 1 }, freshValue: { a: 1 }, proposedValue: {}, owns: [] }).changedElsewhere, []);
  is('9.2 CONTROL a different record does report', planColumnSave({ loadedValue: { a: 1 }, freshValue: { a: 2 }, proposedValue: {}, owns: [] }).changedElsewhere, ['a']);

  /* checkPersonScope must genuinely refuse, not always pass. */
  is('9.3 CONTROL a clean body passes', checkPersonScope({ payload: { key: 'settings' }, myUuid: 'me' }).ok, true);
  is('9.4 CONTROL a dirty one does not', checkPersonScope({ payload: { uuid: 'not-me' }, myUuid: 'me' }).ok, false);

  /* The version reader must genuinely read, not always answer null. */
  is('9.5 CONTROL no version is null', readRecordVersion({}), null);
  is('9.6 CONTROL a version is returned', readRecordVersion({ updated_at: 'x' }), 'x');
  is('9.7 CONTROL the two keys are looked for in a fixed order', RECORD_VERSION_KEYS, ['profile_version', 'updated_at']);

  /* Words. */
  is('9.8 one item reads as itself', listInWords(['a']), 'a');
  is('9.9 two items get "and"', listInWords(['a', 'b']), 'a and b');
  is('9.10 three get commas and an "and"', listInWords(['a', 'b', 'c']), 'a, b and c');
  is('9.11 nothing reads as nothing', listInWords([]), '');
  is('9.12 an unlabelled key shows its own name rather than vanishing', labelForKey('a_key_nobody_labelled'), 'a_key_nobody_labelled');
  is('9.13 a labelled one reads in plain words', labelForKey('voicemail_pin'), 'your voicemail PIN');
  ok('9.14 CONTROL the label map is not empty', Object.keys(FIELD_LABELS).length > 20);

  /* Every settings key measured on 181 has a plain-English label, so the
     sentence in §7.11 can never fall back to a raw column name for a key that
     actually exists on live rows. */
  const missing = Object.keys(SETTINGS()).filter((k) => !(k in FIELD_LABELS));
  is('9.15 every measured settings key has a label', missing, []);

  /* The person-key list must be a real list, or MA-1.8 passes by accident. */
  ok('9.16 CONTROL more than one spelling of "a person" is covered', PERSON_KEYS.length >= 5);
  ok('9.17 CONTROL uuid is one of them', PERSON_KEYS.includes('uuid'));

  /* The sentence with no fields still says the useful half. */
  ok('9.18 an empty field list still names the fault', CHANGED_ELSEWHERE_MESSAGE([]).includes('changed elsewhere'));
}

/* ---- 10 · The audit's adversarial cases (MA-5-a, MA-5-b, MA-5-c) --------- *
 *
 * Every case below FAILED against the code the auditor read. They are written
 * as the audit wrote them, plus the three the brief added: a deliberate clear,
 * two saves inside one second, and the two server states for `if_updated_at`.
 */

/* ---- 10.a MA-5-a: an array-valued key reordered ------------------------- */
{
  /* The audit's reproduction, exactly: an array-valued key this tab only
     reordered. NOTE the live shape of international_calling is NOT a bare
     array - on 181 it is an object whose `countries` is the array (§10.b).
     This case is kept in the shape the audit used, against a key declared as a
     bare-array set, because the MECHANISM is what is being tested. */
  const OWNS = ['group_uuids'];
  const loaded = { group_uuids: ['GB', 'US'] };
  const fresh = { group_uuids: ['GB', 'US', 'IN'] };   // the other tab added IN
  const proposed = { group_uuids: ['US', 'GB'] };      // this tab only reordered

  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: OWNS });

  ok('10.a1 a pure reorder is not counted as an edit', !plan.edited.includes('group_uuids'));
  ok("10.a2 THE DEFECT: the other tab's added element survives", plan.value.group_uuids.includes('IN'));
  is('10.a3 and both original members survive', plan.value.group_uuids.slice().sort(), ['GB', 'IN', 'US']);

  /* Control: a REAL removal by this tab must still be honoured, or 10.a2 could
     be passed by a function that ignores the proposal entirely. */
  const removing = planColumnSave({
    loadedValue: { group_uuids: ['GB', 'US'] },
    freshValue: { group_uuids: ['GB', 'US', 'IN'] },
    proposedValue: { group_uuids: ['GB'] },
    owns: OWNS,
  });
  ok('10.a4 CONTROL this tab removing US still removes it', !removing.value.group_uuids.includes('US'));
  ok("10.a5 CONTROL and the other tab's IN is still kept", removing.value.group_uuids.includes('IN'));

  const bothAdd = planColumnSave({
    loadedValue: { group_uuids: ['GB'] },
    freshValue: { group_uuids: ['GB', 'IN'] },
    proposedValue: { group_uuids: ['GB', 'FR'] },
    owns: OWNS,
  });
  is('10.a6 two tabs each adding one keeps both', bothAdd.value.group_uuids.slice().sort(), ['FR', 'GB', 'IN']);
  is('10.a7 a merged set is not reported as overwritten', bothAdd.overwritten, []);
}

/* ---- 10.b the LIVE shape: the set is one level down --------------------- */
{
  /* Measured on 181, 21 Sep 2026: international_calling is an OBJECT,
     { allowed, countries: [], updated_at }, on 11 rows, and `countries` is the
     ARRAY. A JSON_TABLE walk of every top-level key of settings,
     notification_settings, call_forwarding and greetings looking for
     JSON_TYPE='ARRAY' returned nothing at all; the same walk for 'OBJECT'
     returned six keys at 4,169 rows each, so that zero is a real zero. */
  const OWNS = ['international_calling'];
  const loaded = { international_calling: { allowed: true, countries: ['GB', 'US'], updated_at: '2026-09-16' } };
  const fresh = { international_calling: { allowed: true, countries: ['GB', 'US', 'IN'], updated_at: '2026-09-20' } };
  const proposed = { international_calling: { allowed: true, countries: ['US', 'GB'], updated_at: '2026-09-16' } };

  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: OWNS });
  ok("10.b1 the nested set keeps the other tab's addition", plan.value.international_calling.countries.includes('IN'));
  ok('10.b2 SET_PATHS declares the live path', SET_PATHS.has('international_calling.countries'));
}

/* ---- 10.b-d MA-5-d: the same key arriving as a BARE ARRAY --------------- */
{
  /* No row on 181 carries this shape today - §10.b's JSON_TABLE walk found no
     top-level ARRAY at all - so this is latent, not live. It becomes live the
     day a payload builder sends the older list form. What used to happen was
     not a failed merge: `setAt` replaces any array it meets on its way down
     with a fresh object, so the whole list was rewritten as
     `{ countries: [] }` and the person's countries were gone. */
  const OWNS = ['international_calling'];
  const plan = planColumnSave({
    loadedValue: { international_calling: ['GB', 'US'] },
    freshValue: { international_calling: ['GB', 'US', 'IN'] },   // other tab added IN
    proposedValue: { international_calling: ['US', 'GB'] },      // this tab only reordered
    owns: OWNS,
  });
  const sent = plan.value.international_calling;
  ok('10.b-d1 the list is still a list, not an object', Array.isArray(sent));
  ok('10.b-d2 THE DEFECT: it is not rewritten as { countries: [] }',
    !(sent && !Array.isArray(sent) && 'countries' in sent));
  is('10.b-d3 and every member survives', sent.slice().sort(), ['GB', 'IN', 'US']);

  /* CONTROL 1: this tab genuinely removing one must still remove it, or
     10.b-d3 could be passed by a function that ignores the proposal. */
  const removing = planColumnSave({
    loadedValue: { international_calling: ['GB', 'US'] },
    freshValue: { international_calling: ['GB', 'US', 'IN'] },
    proposedValue: { international_calling: ['GB'] },
    owns: OWNS,
  });
  ok('10.b-d4 CONTROL removing US still removes it', !removing.value.international_calling.includes('US'));
  ok("10.b-d5 CONTROL and the other tab's IN is kept", removing.value.international_calling.includes('IN'));

  /* CONTROL 2: the live object shape must be untouched by this fix. */
  const objectShape = planColumnSave({
    loadedValue: { international_calling: { allowed: true, countries: ['GB'] } },
    freshValue: { international_calling: { allowed: true, countries: ['GB', 'IN'] } },
    proposedValue: { international_calling: { allowed: true, countries: ['GB', 'FR'] } },
    owns: OWNS,
  });
  is('10.b-d6 CONTROL the object shape still merges one level down',
    objectShape.value.international_calling.countries.slice().sort(), ['FR', 'GB', 'IN']);
  is('10.b-d7 CONTROL and keeps its siblings', objectShape.value.international_calling.allowed, true);
}

/* ---- 10.c MA-5-b: a normalised, untouched key must not clobber ---------- */
{
  /* The audit's reproduction, exactly. */
  const OWNS = ['transcription', 'dnd'];
  const loaded = { transcription: 'true', dnd: false };   // stored as text on the row
  const fresh = { transcription: 'false', dnd: false };   // the other tab turned it off
  const proposed = { transcription: true, dnd: false };   // this tab never touched it

  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: OWNS });

  is('10.c1 THE DEFECT: a rehydrated "true" -> true is not an edit', plan.edited, []);
  is("10.c2 and the other tab's real change survives", plan.value.transcription, 'false');
  is('10.c3 nothing is claimed to have been overwritten', plan.overwritten, []);

  /* Control: a REAL change to the same key must still be an edit and still win,
     or 10.c1 could be passed by a function that never edits anything. */
  const real = planColumnSave({
    loadedValue: { transcription: 'true', dnd: false },
    freshValue: { transcription: 'true', dnd: false },
    proposedValue: { transcription: false, dnd: false },
    owns: OWNS,
  });
  is('10.c4 CONTROL genuinely turning it off IS an edit', real.edited, ['transcription']);
  is('10.c5 CONTROL and it is what gets sent', real.value.transcription, false);

  ok('10.c6 "true" and true mean the same for a declared boolean key', meaningEqual('true', true, 'transcription'));
  ok('10.c7 a PIN keeps its leading zero and is NOT numerically normalised', !meaningEqual('0123', 123, 'voicemail_pin'));
  ok('10.c8 an undeclared key is compared exactly as before', !meaningEqual('true', true, 'some_other_key'));
  ok('10.c9 CONTROL the declared boolean list is not empty', BOOLEAN_KEYS.size >= 2);
}

/* ---- 10.d WHEN BOTH CANNOT BE KEPT, SAY SO ------------------------------ */
{
  /* The case the old code could not report at all: two tabs, the SAME owned
     scalar, different values. One has to lose. The person must be told which. */
  const OWNS = ['voicemail_pin', 'transcription'];
  const loaded = { voicemail_pin: { value: '1111' }, transcription: true };
  const fresh = { voicemail_pin: { value: '2222' }, transcription: true };    // other tab
  const proposed = { voicemail_pin: { value: '3333' }, transcription: true }; // this tab

  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: OWNS });

  is('10.d1 this tab still wins, as last writer', plan.value.voicemail_pin.value, '3333');
  is('10.d2 THE DEFECT: the clobbered owned key is now reported', plan.overwritten, ['voicemail_pin']);
  ok('10.d3 and it reaches changedElsewhere, which drives the sentence', plan.changedElsewhere.includes('voicemail_pin'));
  ok('10.d4 the sentence names the field in plain words', OVERWROTE_MESSAGE(plan.overwritten).includes('your voicemail PIN'));
  ok('10.d5 the sentence does NOT claim both were kept', !OVERWROTE_MESSAGE(plan.overwritten).includes('kept both'));

  const quiet = planColumnSave({
    loadedValue: { voicemail_pin: { value: '1111' }, transcription: true },
    freshValue: { voicemail_pin: { value: '1111' }, transcription: true },
    proposedValue: { voicemail_pin: { value: '3333' }, transcription: true },
    owns: OWNS,
  });
  is('10.d6 CONTROL an uncontested edit reports nothing overwritten', quiet.overwritten, []);
  is('10.d7 CONTROL and it is still sent', quiet.value.voicemail_pin.value, '3333');
}

/* ---- 10.e a deliberate clear: null is not absent ------------------------ */
{
  const OWNS = ['away', 'ringtone'];

  const cleared = planColumnSave({
    loadedValue: { away: { value: 'on' }, ringtone: 'classic' },
    freshValue: { away: { value: 'on' }, ringtone: 'classic' },
    proposedValue: { away: null, ringtone: 'classic' },
    owns: OWNS,
  });
  is('10.e1 a null the person sent IS an edit', cleared.edited, ['away']);
  is('10.e2 and it is sent as null, not dropped', cleared.value.away, null);

  const silent = planColumnSave({
    loadedValue: { away: { value: 'on' }, ringtone: 'classic' },
    freshValue: { away: { value: 'on' }, ringtone: 'classic' },
    proposedValue: { ringtone: 'classic' },
    owns: OWNS,
  });
  is('10.e3 an absent key is NOT an edit', silent.edited, []);
  is('10.e4 and the stored value is carried through untouched', silent.value.away, { value: 'on' });

  const otherCleared = planColumnSave({
    loadedValue: { away: { value: 'on' }, ringtone: 'classic' },
    freshValue: { away: null, ringtone: 'classic' },
    proposedValue: { ringtone: 'classic' },
    owns: OWNS,
  });
  is('10.e5 a null the other tab wrote stays null', otherCleared.value.away, null);
  is('10.e6 CONTROL a cleared key is still reported as edited', cleared.edited.length, 1);
}

/* ---- 10.f two saves inside one second ----------------------------------- */
{
  /* MEASURED on 181, 21 Sep 2026:
   *   SHOW COLUMNS FROM users LIKE 'updated_at'      -> datetime, no fraction
   *   SHOW COLUMNS FROM users LIKE 'profile_version' -> bigint unsigned, DEFAULT 1
   *
   * WHICH ONE THIS LANE USES, AND WHY. `updated_at`, compared to the second -
   * and that genuinely cannot tell two writes inside one second apart. The
   * honest consequence is that the SERVER check is not a lock and must never be
   * called one. What actually protects a same-second race is the browser-side
   * rebase, which needs no server at all, and that is what 10.f4-6 prove.
   *
   * `profile_version` is the RIGHT column - a monotonic counter beats a
   * timestamp - and RECORD_VERSION_KEYS already PREFERS it, so the day anything
   * bumps it on this path nothing here has to change. It is deliberately NOT
   * returned by the patch today: nothing writes it on this path, so it would
   * sit at 1 for ever, mask `updated_at` because it is preferred, and turn a
   * weak check into no check at all while looking stronger. */
  const OWNS = ['voicemail_pin', 'transcription'];
  const SAME_SECOND = '2026-09-21T10:00:00.000Z';

  ok('10.f1 profile_version is preferred when a build returns one', RECORD_VERSION_KEYS[0] === 'profile_version');
  is('10.f2 a record carrying only updated_at still yields a version',
    readRecordVersion({ updated_at: SAME_SECOND }), SAME_SECOND);
  is('10.f3 a counter wins over a timestamp when both are there',
    readRecordVersion({ updated_at: SAME_SECOND, profile_version: '7' }), '7');

  const loaded = { voicemail_pin: { value: '1111' }, transcription: true };
  const fresh = { voicemail_pin: { value: '9999' }, transcription: true };     // tab B, same second
  const proposed = { voicemail_pin: { value: '1111' }, transcription: false }; // tab A

  const plan = planColumnSave({ loadedValue: loaded, freshValue: fresh, proposedValue: proposed, owns: OWNS });
  is("10.f4 tab B's PIN survives a same-second race", plan.value.voicemail_pin.value, '9999');
  is("10.f5 and tab A's transcription change survives too", plan.value.transcription, false);
  is('10.f6 nothing had to be overwritten, so nothing is claimed', plan.overwritten, []);
}

/* ---- 10.g MA-5-c: BOTH server states ------------------------------------ */
{
  /* STATE 1 - today's live build on 181. No capability flag. */
  const TODAY = { uuid: 'u-1', user_info: { uuid: 'u-1' } };
  ok("10.g1 today's build does not advertise versions", !serverSupportsVersions(TODAY));
  is('10.g2 so nothing is sent, and the body is the one origin/main sends',
    sendableRecordVersion(TODAY), null);

  /* THE TRAP. A build with the attribute but NOT the capability - exactly what
     applying the info edit alone would produce - must still send nothing. This
     is the assertion that closes MA-5-c on the browser side. */
  const HALF_PATCHED = { uuid: 'u-1', updated_at: '2026-09-21T10:00:00.000Z' };
  is('10.g3 THE DEFECT: a version present without the capability is NOT sent',
    sendableRecordVersion(HALF_PATCHED), null);
  is('10.g4 CONTROL the version really is readable there, so g3 is not a false pass',
    readRecordVersion(HALF_PATCHED), '2026-09-21T10:00:00.000Z');

  /* STATE 2 - the fully patched build. */
  const PATCHED = { uuid: 'u-1', updated_at: '2026-09-21T10:00:00.000Z', [VERSION_CAPABILITY_KEY]: true };
  ok('10.g5 a patched build advertises versions', serverSupportsVersions(PATCHED));
  is('10.g6 and the version is sent', sendableRecordVersion(PATCHED), '2026-09-21T10:00:00.000Z');

  ok('10.g7 the flag is found inside user_info too',
    serverSupportsVersions({ user_info: { [VERSION_CAPABILITY_KEY]: true }, updated_at: '2026-09-21T10:00:00.000Z' }));
  ok('10.g8 a string "true" counts', serverSupportsVersions({ [VERSION_CAPABILITY_KEY]: 'true' }));
  ok('10.g9 an explicit false does not', !serverSupportsVersions({ [VERSION_CAPABILITY_KEY]: false }));
}

/* ---- 10.h MA-5-c: the 422 the browser did not recognise ----------------- */
{
  /* middlewares/validator.js on 181 answers 422, not 400, and isVersionConflict
     only ever knew 409 - so a missed validator edit surfaced as a generic error
     toast and the save was silently lost. */
  const the422 = { response: { status: 422, data: { message: '"if_updated_at" is not allowed' } } };
  const other422 = { response: { status: 422, data: { message: '"key" must be one of: settings' } } };
  const the409 = { response: { status: 409, data: { message: 'changed while you had it open' } } };
  const the500 = { response: { status: 500, data: { message: 'boom' } } };

  ok('10.h1 a 422 naming the field is recognised', isUnsupportedVersionField(the422));
  ok('10.h2 CONTROL a 422 about something else is NOT', !isUnsupportedVersionField(other422));
  ok('10.h3 CONTROL a 409 is not mistaken for it', !isUnsupportedVersionField(the409));
  ok('10.h4 and a 409 is still a conflict', isVersionConflict(the409));
  ok('10.h5 a 422 is NOT treated as a conflict', !isVersionConflict(the422));

  const first = decideRetry(the422, 1);
  ok('10.h6 the first 422 retries', first.retry);
  ok('10.h7 and it drops the version', first.dropVersion);
  ok('10.h8 and it does not re-read: nothing was written', !first.reread);
  ok('10.h9 a second 422 gives up rather than looping', !decideRetry(the422, 2).retry);

  const real = decideRetry(other422, 1);
  ok('10.h10 CONTROL a real 422 is not retried', !real.retry);
  is('10.h11 CONTROL and it is handed back with no message of ours', real.message, null);

  const conflict = decideRetry(the409, 1);
  ok('10.h12 a 409 still retries', conflict.retry);
  ok('10.h13 and it DOES re-read', conflict.reread);
  ok('10.h14 and it keeps the version', !conflict.dropVersion);
  is('10.h15 a second 409 gives up and says so', decideRetry(the409, 2).message, CONFLICT_GAVE_UP_MESSAGE);
  ok("10.h16 a 500 is somebody else's problem", !decideRetry(the500, 1).retry);
  is('10.h17 CONTROL the retry limit is still one', CONFLICT_RETRY_LIMIT, 1);
}

/* ---- 10.i the set merge on its own -------------------------------------- */
{
  is('10.i1 nobody moved', mergeSet(['a'], ['a'], ['a']), ['a']);
  is('10.i2 only I added', mergeSet(['a'], ['a'], ['a', 'b']), ['a', 'b']);
  is('10.i3 only they added', mergeSet(['a'], ['a', 'c'], ['a']), ['a', 'c']);
  is('10.i4 both added', mergeSet(['a'], ['a', 'c'], ['a', 'b']), ['a', 'c', 'b']);
  is('10.i5 I removed, they added', mergeSet(['a', 'b'], ['a', 'b', 'c'], ['a']), ['a', 'c']);
  is('10.i6 I reordered only', mergeSet(['a', 'b'], ['a', 'b', 'c'], ['b', 'a']), ['a', 'b', 'c']);
  is('10.i7 both removed the same one', mergeSet(['a', 'b'], ['a'], ['a']), ['a']);
  is('10.i8 a non-array is treated as empty rather than throwing', mergeSet(null, undefined, 'x'), []);
  ok('10.i9 CONTROL the merge is not just "return fresh"',
    JSON.stringify(mergeSet(['a'], ['a'], ['a', 'b'])) !== JSON.stringify(['a']));

  is('10.i10 comparing a set ignores order', normaliseForCompare(['b', 'a'], 'group_uuids'), ['a', 'b']);
  is('10.i11 but an undeclared array keeps its order', normaliseForCompare(['b', 'a'], 'not_a_set'), ['b', 'a']);
}

console.log(`account-concurrency: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
