/* Saving one section of the company record.
 *
 * Ten screens write to one record. The two failures these tests exist to stop
 * are both losses of data nobody asked to change:
 *
 *   A save built on a load that FAILED. The form is showing built-in defaults,
 *   not the company's values, and saving writes the defaults over them. Nine
 *   screens showed a banner saying exactly this and left Save enabled.
 *
 *   A save that does not name its section, so the whole record is written back
 *   from a copy that may be minutes old and that ten other screens also edit.
 *
 * Most of what follows is one or the other of those wearing a different hat.
 * Holidays, greetings, security and operational hours appear again and again in
 * the fixtures because they are what was actually lost the last time this went
 * wrong — see src/lib/person-profile-fields.ts.
 */

const {
  companySaveGate,
  buildCompanySectionSave,
  GREETINGS_KEY,
  LOAD_FAILED_REASON,
  STILL_LOADING_REASON,
  ALREADY_SAVING_REASON,
  NOTHING_CHANGED_REASON,
  EMPTY_ONLY_REASON,
} = require('./company-settings-save.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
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

/* ------------------------------------------------ whether a screen may save */

is(
  'a screen whose load failed may not save',
  companySaveGate({ loading: false, loadFailed: true }).canSave,
  false,
);

is(
  'and it is told why, in words about what to do',
  companySaveGate({ loading: false, loadFailed: true }).reason,
  LOAD_FAILED_REASON,
);

is(
  'a failed load beats a still-loading one, because only one of them loses data',
  companySaveGate({ loading: true, loadFailed: true }).reason,
  LOAD_FAILED_REASON,
);

is(
  'a screen still loading may not save',
  companySaveGate({ loading: true, loadFailed: false }).reason,
  STILL_LOADING_REASON,
);

is(
  'a screen already saving may not save again',
  companySaveGate({ loading: false, loadFailed: false, saving: true }).reason,
  ALREADY_SAVING_REASON,
);

is(
  'a screen with nothing changed may not save',
  companySaveGate({ loading: false, loadFailed: false, dirty: false }).reason,
  NOTHING_CHANGED_REASON,
);

is(
  'a screen that does not track dirty at all is not blocked by it',
  companySaveGate({ loading: false, loadFailed: false }).canSave,
  true,
);

is(
  'a loaded, idle, edited screen may save and is given no reason not to',
  companySaveGate({ loading: false, loadFailed: false, saving: false, dirty: true }),
  { canSave: true, disabled: false, reason: null },
);

is(
  'disabled is the inverse of canSave, so a button can use it directly',
  companySaveGate({ loading: false, loadFailed: true }).disabled,
  true,
);

/* ------------------------------------------------------------- the payload */

/* A company record with something in every section that has ever been lost. */
const loaded = {
  uuid: 'company-default-row',
  settings: {
    company_holidays: { version: 1, items: [{ title: 'Diwali', from: '2026-11-08' }] },
    company_security: { mfa: { required: true }, ip_allowlist: ['10.0.0.1'] },
    operational_hours: { closed_hour_action: { type: 'voicemail', enabled: true } },
    company_messaging: { sms_enabled: true },
    recording: { enabled: true, apply: true, locked: true },
  },
  greetings: {
    welcome_greeting: { enabled: true, value: 'welcome.wav' },
    voicemail: { enabled: true, value: 'vm.wav' },
  },
};

const refusedOnFailedLoad = buildCompanySectionSave({
  loaded,
  loadFailed: true,
  only: ['company_holidays'],
  values: { company_holidays: { version: 1, items: [] } },
});

is('a failed load produces no payload at all', refusedOnFailedLoad.ok, false);
is('and the same sentence the button shows', refusedOnFailedLoad.reason, LOAD_FAILED_REASON);
ok('nothing is handed back that could later be sent', !('payload' in refusedOnFailedLoad));

const noSection = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: [],
  values: {},
});

is('a save naming no section is refused', noSection.ok, false);
is('and says it would have replaced the whole record', noSection.reason, EMPTY_ONLY_REASON);

const undeclared = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: ['company_holidays'],
  values: { company_holidays: {}, company_security: { mfa: { required: false } } },
});

is('a value for a key the screen did not declare is refused', undeclared.ok, false);
ok(
  'and the refusal names the key, so the mistake is findable',
  undeclared.reason.includes('company_security'),
);

/* The ordinary case: Holidays saves its own section. */
const holidaySave = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: ['company_holidays'],
  values: { company_holidays: { version: 1, items: [{ title: 'Eid', from: '2026-03-20' }] } },
});

ok('an ordinary save builds a payload', holidaySave.ok === true);
is(
  'the edited section is what the screen passed',
  holidaySave.payload.settings.company_holidays.items,
  [{ title: 'Eid', from: '2026-03-20' }],
);
is(
  'saving holidays does not delete the security settings',
  holidaySave.payload.settings.company_security,
  loaded.settings.company_security,
);
is(
  'saving holidays does not delete the opening hours or the closed-hour action',
  holidaySave.payload.settings.operational_hours,
  loaded.settings.operational_hours,
);
is(
  'saving holidays does not delete the recording rule or its flags',
  holidaySave.payload.settings.recording,
  loaded.settings.recording,
);
is(
  'saving holidays does not delete anybody’s greetings',
  holidaySave.payload.greetings,
  loaded.greetings,
);
is(
  'only names the one section, so the server replaces nothing else',
  holidaySave.payload.only,
  ['company_holidays'],
);
is('the record’s own uuid is kept, so no second company row is created', holidaySave.payload.uuid, 'company-default-row');

/* A screen clearing its own section says so with undefined, and that has to
   survive: saveCompanyDefaults reads a present-but-undefined key as "remove". */
const cleared = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: ['company_messaging'],
  values: { company_messaging: undefined },
});

ok('clearing a section is allowed', cleared.ok === true);
ok(
  'the cleared key is present and undefined, not silently absent',
  'company_messaging' in cleared.payload.settings &&
    cleared.payload.settings.company_messaging === undefined,
);
is(
  'and clearing one section still leaves the others alone',
  cleared.payload.settings.company_holidays,
  loaded.settings.company_holidays,
);

/* Greetings. The screen that edits them declares them; every other screen must
   carry them back untouched and must not list them in `only`. */
const greetingSave = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: [GREETINGS_KEY],
  values: {},
  greetings: { welcome_greeting: { enabled: true, value: 'new-welcome.wav' } },
});

ok('the greetings screen may save greetings', greetingSave.ok === true);
is(
  'and what it saves is what it passed',
  greetingSave.payload.greetings.welcome_greeting.value,
  'new-welcome.wav',
);
is('greetings is the only section it claims', greetingSave.payload.only, [GREETINGS_KEY]);

const notTheGreetingsScreen = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: ['company_security'],
  values: { company_security: { mfa: { required: true } } },
  /* A screen passing greetings it never edited - the shape several screens
     already use - must not be taken as an instruction about them. */
  greetings: {},
});

is(
  'a screen that did not declare greetings sends the loaded ones, not the empty object it passed',
  notTheGreetingsScreen.payload.greetings,
  loaded.greetings,
);
ok(
  'and greetings is absent from only, so the server is never asked to replace them',
  !notTheGreetingsScreen.payload.only.includes(GREETINGS_KEY),
);

/* Two sections at once - Voicemail edits a pair. */
const twoSections = buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: ['company_voicemail', 'company_voicemail_notify'],
  values: { company_voicemail: { a: 1 }, company_voicemail_notify: { b: 2 } },
});

is('both declared sections are written', twoSections.payload.only, [
  'company_voicemail',
  'company_voicemail_notify',
]);
is(
  'and the sections that were already there are still there',
  Object.keys(twoSections.payload.settings).sort(),
  [
    'company_holidays',
    'company_messaging',
    'company_security',
    'company_voicemail',
    'company_voicemail_notify',
    'operational_hours',
    'recording',
  ],
);

/* A company that has never saved anything. */
const firstEver = buildCompanySectionSave({
  loaded: null,
  loadFailed: false,
  only: ['company_holidays'],
  values: { company_holidays: { version: 1, items: [] } },
});

ok('a company with no record yet can still make its first save', firstEver.ok === true);
ok('with no uuid, so the server creates the row', !('uuid' in firstEver.payload));
is('and no greetings claim', firstEver.payload.greetings, {});

/* The input is never mutated: a screen holding the loaded record in react-query
   cache must not find it changed underneath. */
const before = JSON.stringify(loaded);
buildCompanySectionSave({
  loaded,
  loadFailed: false,
  only: ['company_holidays'],
  values: { company_holidays: { version: 9, items: [] } },
});
is('the loaded record is not mutated', JSON.stringify(loaded), before);

/* -------------------------------------------------------------------------- */

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
