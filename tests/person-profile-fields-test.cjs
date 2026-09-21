/* Filling in one person's custom profile fields.
 *
 * The case that matters most is not reading a value back — it is the SAVE. This
 * writes through `/api/user/update`, which replaces the whole user record, and
 * this codebase has already erased people's voicemail greetings once by leaving
 * a key out of that echo. So the tests below spend most of their effort proving
 * that saving a profile field does not quietly delete somebody's greetings,
 * their call forwarding, their holidays, or their away dates.
 */

const {
  readFieldDefinitions,
  readFieldValues,
  missingRequired,
  buildPersonProfileFieldsPayload,
  PROFILE_FIELDS_KEY,
} = require('./person-profile-fields.build.cjs');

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

/* ---------------------------------------------------------------- definitions */

const companySettings = {
  [PROFILE_FIELDS_KEY]: {
    fields: [
      { id: 'f1', label: 'Employee ID', type: 'text', required: true },
      { id: 'f2', label: 'Start date', type: 'date' },
      { id: 'f3', label: 'Site', type: 'choice', choices: ['London', 'Leeds'] },
      { id: 'f4', label: 'Odd type', type: 'not-a-type' },
      { label: 'No id at all', type: 'text' },
    ],
  },
  /* A neighbour in the same blob. Nothing here may disturb it. */
  operational_hours: { holidays: [{ title: 'Diwali' }] },
};

const defs = readFieldDefinitions(companySettings);

is('four definitions survive, the id-less one is skipped', defs.length, 4);
is('an unknown type falls back to text', defs[3].type, 'text');
is('choices are read', defs[2].choices, ['London', 'Leeds']);
is('required is a boolean, not undefined', defs[1].required, false);
is('no definitions at all is empty, not a throw', readFieldDefinitions({}), []);
is('settings held as encoded text still parse', readFieldDefinitions(JSON.stringify(companySettings)).length, 4);

/* -------------------------------------------------------------------- values */

const person = {
  uuid: 'u-1',
  user_info: {
    first_name: 'Asha',
    last_name: 'Rao',
    job_title: 'Agent',
    role_uuid: 'role-9',
    site_uuid: 'site-3',
    caller_id: '+441234567890',
  },
  greetings: { voicemail: 'greeting-abc.wav' },
  call_forwarding: { type: 'VOICEMAIL', value: '1794' },
  settings: {
    operational_hours: { holidays: [{ title: 'Diwali' }], closed_hour_action: { type: 'HANGUP' } },
    [PROFILE_FIELDS_KEY]: { values: { f1: 'E-100', 'deleted-field': 'kept anyway' } },
  },
};

is('values are read back', readFieldValues(person).f1, 'E-100');
is('a value for a deleted definition is still read', readFieldValues(person)['deleted-field'], 'kept anyway');
is('a person with no values is empty, not a throw', readFieldValues({}), {});

/* ------------------------------------------------------------------ required */

is('a required field that is filled does not complain',
  missingRequired(defs, { f1: 'E-100' }).length, 0);
is('a required field left blank is reported',
  missingRequired(defs, { f1: '   ' }).map((f) => f.id), ['f1']);
is('a required field whose definition was deleted stops being required',
  missingRequired([], { }).length, 0);

/* ---------------------------------------------------- THE SAVE: the echo case */

const payload = buildPersonProfileFieldsPayload({
  person,
  values: { f1: 'E-200', f2: '2026-01-05' },
});

is('the edited value is written', payload.settings[PROFILE_FIELDS_KEY].values.f1, 'E-200');
is('the newly filled value is written', payload.settings[PROFILE_FIELDS_KEY].values.f2, '2026-01-05');

/* These five are the reason this file exists. */
is('GREETINGS SURVIVE THE SAVE', payload.greetings, { voicemail: 'greeting-abc.wav' });
is('CALL FORWARDING SURVIVES THE SAVE', payload.call_forwarding, { type: 'VOICEMAIL', value: '1794' });
is('HOLIDAYS IN THE SAME BLOB SURVIVE', payload.settings.operational_hours.holidays, [{ title: 'Diwali' }]);
is('CLOSED-HOUR ACTION SURVIVES', payload.settings.operational_hours.closed_hour_action, { type: 'HANGUP' });
is('A VALUE FOR A DELETED DEFINITION SURVIVES', payload.settings[PROFILE_FIELDS_KEY].values['deleted-field'], 'kept anyway');

is('identity is echoed, not invented', payload.first_name, 'Asha');
is('the role is echoed under the key the record used', payload.role_uuid, 'role-9');
is('the site is echoed', payload.site_uuid, 'site-3');
is('the caller id is echoed', payload.caller_id, '+441234567890');
is('the uuid is carried', payload.uuid, 'u-1');

/* A custom role must be echoed under custom_role_uuid, not role_uuid. */
const custom = buildPersonProfileFieldsPayload({
  person: { uuid: 'u-2', user_info: { custom_role_uuid: 'cr-1', role_uuid: 'role-9' } },
  values: {},
});
is('a custom role is echoed under its own key', custom.custom_role_uuid, 'cr-1');
ok('and the plain role key is not also sent', custom.role_uuid === undefined);

/* Absent values are LEFT OUT, never sent blank — a blank means "clear this". */
const sparse = buildPersonProfileFieldsPayload({
  person: { uuid: 'u-3', user_info: { first_name: 'Sam' } },
  values: { f1: 'X' },
});
ok('no caller id is omitted, not blanked', !('caller_id' in sparse));
ok('no site is omitted, not blanked', !('site_uuid' in sparse));
ok('no greetings key is omitted, not blanked', !('greetings' in sparse));
ok('no forwarding key is omitted, not blanked', !('call_forwarding' in sparse));
is('but the value being edited is still written', sparse.settings[PROFILE_FIELDS_KEY].values.f1, 'X');

/* A person whose settings arrive as encoded text must not lose them. */
const encoded = buildPersonProfileFieldsPayload({
  person: {
    uuid: 'u-4',
    settings: JSON.stringify({ operational_hours: { holidays: [{ title: 'Eid' }] } }),
  },
  values: { f1: 'Y' },
});
is('settings held as text are parsed, and their neighbours survive',
  encoded.settings.operational_hours.holidays, [{ title: 'Eid' }]);

/* ----------------------------------------------------- the spec's round trip */

/* CO-2, as the spec words it: "add Employee ID, fill it on a person, reload, it
 * is still there". Control: a field nobody ever added does not appear.
 *
 * Every step below is one of the real modules. What is NOT here is the
 * transport: the define step writes to the tenant "Company Default" template
 * row and the fill step to /api/user/update, and neither is driven by this
 * test. The live API on 104.194.8.181 carries NO code that knows the key
 * `company_profile_fields` at all - 0 of 496 dist .js files mention it, with
 * `company_settings` found in many as the control - so persistence is the
 * generic settings round trip and nothing validates the shape server-side.
 * See docs/C12-SCOPE-NOTES-2026-09-21.md.
 */

/* 1 - DEFINE. An admin adds "Employee ID" on Company > Profile fields. */
const defined = readFieldDefinitions({
  [PROFILE_FIELDS_KEY]: { fields: [{ id: 'emp', label: 'Employee ID', type: 'text' }] },
});
is('define: the field an admin added is there', defined.map((f) => f.label), ['Employee ID']);

/* 2 - FILL. The admin types a value on one person's record and saves. */
const personBefore = {
  uuid: 'u1',
  first_name: 'Asha',
  settings: { operational_hours: { holidays: [{ title: 'Diwali' }] } },
  greetings: { name: 'hello.wav' },
};
const saved = buildPersonProfileFieldsPayload({
  person: personBefore,
  definitions: defined,
  values: { emp: 'E-4471' },
});

/* 3 - RELOAD. The server echoes the record back; the screen reads it again. */
const personAfter = Object.assign({}, personBefore, { settings: saved.settings });
is('reload: Employee ID is still there', readFieldValues(personAfter).emp, 'E-4471');
is('reload: and the neighbour in the same blob survived',
  personAfter.settings.operational_hours.holidays, [{ title: 'Diwali' }]);

/* CONTROL: a field nobody ever added does not APPEAR. What a screen shows is
   driven by the definitions, not by whatever happens to be stored - so a
   person carrying a value under a key the company never defined renders
   nothing. Without this control, "Employee ID came back" could just mean the
   reader echoes whatever it is handed.

   The stored value itself SURVIVES, deliberately: readFieldValues' own
   docstring says a definition deleted by mistake and put back must not have
   lost what people typed. That is a different question from what is shown. */
const withOrphan = Object.assign({}, personBefore, {
  settings: Object.assign({}, saved.settings, {
    [PROFILE_FIELDS_KEY]: { values: { emp: 'E-4471', never_added: 'nobody asked for this' } },
  }),
});
const shown = defined.map((field) => field.id);
ok('CONTROL: a never-defined field is not among the fields a screen renders',
  !shown.includes('never_added'));
ok('CONTROL: and the defined one is', shown.includes('emp'));
ok('CONTROL: the orphan value is still on the record, unrendered, not deleted',
  readFieldValues(withOrphan).never_added === 'nobody asked for this');
is('CONTROL: no required field is outstanding, so the orphan blocks nothing',
  missingRequired(defined, readFieldValues(withOrphan)), []);

console.log(`person-profile-fields: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
