/* What breaks if you delete this recording.
 *
 * The fixtures are real. `ivr_option` is the live JSON shape from
 * mcm_1787817157170 on 104.194.8.181:
 *
 *     [ { "key": 1, "type": "GREETING", "label": "welcome message",
 *         "value": "dce05fc9-88cf-4025-8c3b-092dc2ef5a29.mp3" } ]
 *
 * and the company greetings blob is the live `greetings` section, whose four
 * slots are ring_tone, voicemail, on_hold_music and welcome_greeting, each an
 * object of `{ label, value, enabled }` rather than a bare string.
 *
 * The two shapes matter more than they look. A reference is a FILE NAME, never
 * the library row's uuid — nothing anywhere stores the uuid. A check that
 * matched on uuid would return "nothing is using this" for every recording on
 * the platform and read as a clean bill of health. The first test below is that
 * control.
 *
 * `danglingGreetingReferences` is tested against the one that is already broken:
 * IVR "akash" in tenant mcm_1787814329776 points key 1 at
 * f873dd6c-d676-425d-9309-ec6501e6ad88.mp3, which is not among that tenant's 31
 * library rows. 16 IVR greeting references exist across 13 tenants and that is
 * the one that dangles.
 */

const {
  greetingUses,
  greetingDeleteAdvice,
  danglingGreetingReferences,
} = require('./greeting-in-use.build.cjs');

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

/* ---- Real shapes -------------------------------------------------------- */

const WELCOME = {
  uuid: '1c73d99d-14d2-4ab3-a913-2dc6332cc863',
  name: 'Welcome message',
  filename: 'dce05fc9-88cf-4025-8c3b-092dc2ef5a29.mp3',
  type: 'greeting',
  is_default: 0,
};

const UNUSED = {
  uuid: 'aaaaaaaa-0000-4000-8000-000000000001',
  name: 'Old draft',
  filename: '00000000-0000-4000-8000-000000000001.mp3',
  type: 'greeting',
  is_default: 0,
};

/* A platform default, as the four `is_default = 1` rows in every tenant are. */
const PLATFORM_DEFAULT = {
  uuid: '5b6ecf4c-4df2-43fe-b2c7-dd12f457824d',
  name: 'Default Recording',
  filename: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
  type: 'voicemail',
  is_default: 1,
};

const MAIN_MENU = {
  uuid: 'fc641260-b113-4455-86ad-319d1bd2195e',
  name: 'Main menu',
  ivr_option: [
    { key: 1, type: 'GREETING', label: 'welcome message', value: WELCOME.filename },
    { key: 2, type: 'USER', label: 'Sales', value: '101' },
  ],
  invalid_sound: null,
};

const COMPANY_GREETINGS = {
  ring_tone: { label: 'Select', value: '', enabled: false, override: false },
  voicemail: { label: 'Select', value: '', enabled: false, override: false },
  on_hold_music: {
    label: 'Hold music - Bach Prelude',
    value: 'a2e046e2-4d0c-4d2e-8a0e-4311c1ddf9c0.mp3',
    enabled: true,
  },
  welcome_greeting: { label: 'Welcome message', value: WELCOME.filename, enabled: true },
};

/* ---- The control: matching is on file name, not uuid -------------------- */

const byUuidTrap = greetingUses({
  greeting: WELCOME,
  /* An IVR whose option holds the library row's UUID rather than its file name.
     Nothing in the data looks like this. If the module matched on uuid, this
     would report a use and the real fixture below would not. */
  ivrs: [{ uuid: 'i', name: 'Wrong menu', ivr_option: [{ key: 1, type: 'GREETING', value: WELCOME.uuid }] }],
});
is('a uuid in an option is not a reference', byUuidTrap.length, 0);

const byFilename = greetingUses({ greeting: WELCOME, ivrs: [MAIN_MENU] });
is('a file name in an option is', byFilename.length, 1);
is('named as the menu the admin knows', byFilename[0].where, 'Main menu');
is('and classed as breaking a call', byFilename[0].severity, 'caller-hears-nothing');
ok(
  'the consequence names the key a caller presses',
  byFilename[0].consequence ===
    'A caller who presses 1 for "welcome message" on "Main menu" hears nothing where this recording should play.',
);

/* Non-greeting options are not references. Key 2 routes to extension 101. */
ok('a routing option is not a recording reference', byFilename.length === 1);

/* ---- Nothing is using it ------------------------------------------------ */

const clean = greetingDeleteAdvice({
  greeting: UNUSED,
  ivrs: [MAIN_MENU],
  companyGreetings: COMPANY_GREETINGS,
});
is('an unused recording is not in use', clean.inUse, false);
is('and breaks nothing', clean.breaksACall, false);
is('the confirmation says so rather than asking "are you sure"', clean.body, 'Nothing is using this recording, so deleting it changes no call.');
is('and needs no extra friction', clean.requireExplicitConfirm, false);
is('the button is plain', clean.confirmLabel, 'Delete recording');

/* ---- Something is using it ---------------------------------------------- */

const used = greetingDeleteAdvice({
  greeting: WELCOME,
  ivrs: [MAIN_MENU],
  companyGreetings: COMPANY_GREETINGS,
  queues: [
    { uuid: 'q1', name: 'Support queue', greetings: { welcome: WELCOME.filename } },
  ],
  people: [{ uuid: 'u1', name: 'Priya', greetings: { voicemail: WELCOME.filename } }],
});
is('four things use it', used.uses.length, 4);
is('and a caller would meet silence', used.breaksACall, true);
is('so the confirmation says that in its heading', used.title, 'Callers will hear silence if you delete "Welcome message"');
is('and the button says what it will cost', used.confirmLabel, 'Delete and leave those silent');
is('and it takes a deliberate confirmation', used.requireExplicitConfirm, true);
ok('the body lists the company-wide one', used.body.indexOf('across the whole company') !== -1);
ok('and the queue', used.body.indexOf('Support queue') !== -1);
ok('and the person', used.body.indexOf('Priya') !== -1);
ok(
  'and tells the admin what to do instead of only what not to do',
  used.body.indexOf('Change them to another recording first') !== -1,
);

/* Deletion is never refused. An admin replacing a recording is entitled to
   delete the old one. */
ok('there is no "blocked" state', !('blocked' in used));

/* ---- Configured but not playing ----------------------------------------- */

const parked = greetingDeleteAdvice({
  greeting: WELCOME,
  companyGreetings: {
    /* Chosen, then switched off. Still a reference: switching it back on after
       the file is gone is the trap this catches. */
    welcome_greeting: { label: 'Welcome message', value: WELCOME.filename, enabled: false },
  },
});
is('a disabled slot is still a reference', parked.inUse, true);
is('but no caller meets it today', parked.breaksACall, false);
is('so the friction is not applied', parked.requireExplicitConfirm, false);
is('and the button is honest about it', parked.confirmLabel, 'Delete anyway');
ok(
  'the body says switching it back on would play nothing',
  parked.body.indexOf('Switching it back on would play nothing') !== -1,
);

/* ---- Platform defaults --------------------------------------------------- */

const platform = greetingDeleteAdvice({ greeting: PLATFORM_DEFAULT });
is('a platform default is reported as in use', platform.inUse, true);
is('without claiming a caller meets silence', platform.breaksACall, false);
is('flagged by its own severity', platform.uses[0].severity, 'platform-default');
ok(
  'and described as affecting companies that never chose their own',
  platform.uses[0].consequence.indexOf('never chose one of their own') !== -1,
);

/* ---- The per-menu sounds ------------------------------------------------- */

const exitSound = greetingUses({
  greeting: WELCOME,
  ivrs: [{ uuid: 'i2', name: 'After hours', exit_sound: WELCOME.filename, ivr_option: [] }],
});
is('a menu closing sound counts', exitSound.length, 1);
ok('and is named as such', exitSound[0].consequence.indexOf('the closing message') !== -1);

/* ---- A recording with no file name -------------------------------------- */

is('a row with no file name has no references', greetingUses({ greeting: { name: 'Broken row' } }).length, 0);

/* ---- The ones already broken -------------------------------------------- */

/* mcm_1787814329776: IVR "akash" points at a file that is not in the library. */
const AKASH = {
  uuid: 'c5aacfa4-d08d-4487-8328-729eadd7ce05',
  name: 'akash',
  ivr_option: [
    { key: 1, type: 'GREETING', label: 'zakkyy', value: 'f873dd6c-d676-425d-9309-ec6501e6ad88.mp3' },
  ],
};
const TEST_IVR = {
  uuid: 'fc641260-b113-4455-86ad-319d1bd2195e',
  name: 'Test IVR',
  ivr_option: [
    { key: 1, type: 'GREETING', label: 'Waiting tune', value: 'df72ec25-375a-4c5e-bad0-f10bdf385a79.mp3' },
  ],
};
const LIBRARY = [
  { uuid: 'l1', filename: 'df72ec25-375a-4c5e-bad0-f10bdf385a79.mp3', name: 'Waiting tune' },
  { uuid: 'l2', filename: WELCOME.filename, name: 'Welcome message' },
];

const dangling = danglingGreetingReferences(LIBRARY, { ivrs: [AKASH, TEST_IVR] });
is('one reference dangles, the other does not', dangling.length, 1);
is('and it is the one that does', dangling[0].filename, 'f873dd6c-d676-425d-9309-ec6501e6ad88.mp3');
is('named by the menu an admin would go and fix', dangling[0].where, 'akash');
ok(
  'and described as what a caller meets',
  dangling[0].consequence ===
    'A caller who presses 1 on "akash" hears nothing: the recording it points at is not in your library.',
);

/* THE CONTROL THAT MAKES THE ZERO MEAN SOMETHING. An empty library is a list
   that failed to load, not a library with nothing in it. Declaring every
   reference broken on the strength of it would fill an admin's screen with
   false alarms the moment a request timed out. */
is('an empty library reports nothing rather than everything', danglingGreetingReferences([], { ivrs: [AKASH, TEST_IVR] }).length, 0);

/* The same reference reached twice is reported once. */
const twice = danglingGreetingReferences(LIBRARY, { ivrs: [AKASH, AKASH] });
is('a duplicate reference is reported once', twice.length, 1);

/* Company and queue references dangle too. */
const companyDangling = danglingGreetingReferences(LIBRARY, {
  companyGreetings: { on_hold_music: { value: 'gone.mp3', enabled: true }, welcome_greeting: { value: WELCOME.filename, enabled: true } },
  queues: [{ uuid: 'q', name: 'Support queue', greetings: { welcome: 'also-gone.mp3' } }],
});
is('two more dangling references found', companyDangling.length, 2);
ok('one on the company', companyDangling.some((row) => row.kind === 'Company'));
ok('one on a queue', companyDangling.some((row) => row.kind === 'Call queue'));
ok(
  'and the slot is named in words, not as a key',
  companyDangling.some((row) => row.consequence.indexOf('hold music') !== -1),
);

/* An empty slot is not a dangling reference. Three of the four company slots
   carry `value: ""` on live tenants. */
is(
  'an unset slot is not reported',
  danglingGreetingReferences(LIBRARY, { companyGreetings: COMPANY_GREETINGS }).length,
  1,
);

/* ---- Nothing is mutated -------------------------------------------------- */

const beforeIvr = JSON.stringify(MAIN_MENU);
const beforeCompany = JSON.stringify(COMPANY_GREETINGS);
greetingDeleteAdvice({ greeting: WELCOME, ivrs: [MAIN_MENU], companyGreetings: COMPANY_GREETINGS });
danglingGreetingReferences(LIBRARY, { ivrs: [MAIN_MENU], companyGreetings: COMPANY_GREETINGS });
is('the menu is not mutated', JSON.stringify(MAIN_MENU), beforeIvr);
is('the company greetings are not mutated', JSON.stringify(COMPANY_GREETINGS), beforeCompany);

/* -------------------------------------------------------------------------- */

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
