/* Saving the four greeting slots from My Account > Greetings.
 *
 * The defect: two of the four were written under a name the switch never reads.
 *
 *   form field         written (before)   read by dialplan_service.py
 *   welcome_greeting   welcome            welcome_greeting      -> never matched
 *   on_hold_music      hold               on_hold_music         -> never matched
 *   ring_tone          ring_tone          ring_tone             -> matched
 *   voicemail          voicemail          voicemail             -> matched
 *
 * The two that matched are the control, in the code and in the data. On the
 * live central database on 104.194.8.181, 20 Sep 2026, of 4,185 users rows with
 * valid greetings JSON: welcome 4,162 / welcome_greeting 23; hold 4,162 /
 * on_hold_music 23; ring_tone 4,185; voicemail 4,185.
 */

const {
  GREETING_LEGACY_KEYS,
  GREETING_SLOT_KEYS,
  buildPersonalGreetingsPayload,
  greetingSlotValue,
  parseGreetings,
} = require('./personal-greetings-payload.build.cjs');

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

/* The form's `greetings` object, as react-hook-form holds it on this page. */
const form = (overrides = {}) => ({
  welcome_greeting: {
    enabled: true,
    value: { label: 'Asha welcome', value: 'asha-welcome.wav', uuid: 'g-1', is_default: false },
  },
  voicemail: {
    enabled: true,
    value: { label: 'Asha voicemail', value: 'asha-vm.wav', uuid: 'g-2', is_default: false },
  },
  ring_tone: {
    enabled: false,
    value: { label: '', value: '', uuid: undefined, is_default: undefined },
  },
  on_hold_music: {
    enabled: true,
    value: { label: 'Office hold', value: 'hold-jazz.wav', uuid: 'g-3', is_default: true },
  },
  ...overrides,
});

/* ── THE FIX: the router's spelling is written ───────────────────────────── */

const fresh = buildPersonalGreetingsPayload({}, form());

is('the router reads welcome_greeting, so it is written', fresh.welcome_greeting.value, 'asha-welcome.wav');
is('the router reads on_hold_music, so it is written', fresh.on_hold_music.value, 'hold-jazz.wav');

/* CONTROL: the two slots that always worked still carry exactly what they did. */
is('CONTROL: ring_tone unchanged in name', Object.prototype.hasOwnProperty.call(fresh, 'ring_tone'), true);
is('CONTROL: voicemail unchanged in name', fresh.voicemail.value, 'asha-vm.wav');

/* ── AND the short names the app still reads are kept ────────────────────── */

is('the legacy welcome is kept', fresh.welcome.value, 'asha-welcome.wav');
is('the legacy hold is kept', fresh.hold.value, 'hold-jazz.wav');
ok('both spellings agree on the file', fresh.welcome.value === fresh.welcome_greeting.value);
ok('both spellings agree on enabled', fresh.hold.enabled === fresh.on_hold_music.enabled);

/* voicemail and ring_tone have no second name to write. */
is('voicemail has no alias of its own', GREETING_LEGACY_KEYS.voicemail, 'voicemail');
is('ring_tone has no alias of its own', GREETING_LEGACY_KEYS.ring_tone, 'ring_tone');
is('exactly four slots are owned', GREETING_SLOT_KEYS.length, 4);

/* ── The five fields that must survive the round trip ────────────────────── */

is('label survives', fresh.welcome_greeting.label, 'Asha welcome');
is('uuid survives', fresh.welcome_greeting.uuid, 'g-1');
is('is_default survives', fresh.on_hold_music.is_default, true);
ok('enabled survives as a boolean', fresh.welcome_greeting.enabled === true);
ok('an off slot is written as off, not dropped', fresh.ring_tone.enabled === false);

/* ── The second defect: the old save replaced the whole column ───────────── */

const stored = {
  welcome_greeting: { enabled: true, label: 'Set by an admin', value: 'admin-welcome.wav', override: true },
  something_else: { kept: true },
  voicemail: { enabled: true, label: 'Old voicemail', value: 'old-vm.wav' },
};

const merged = buildPersonalGreetingsPayload(stored, form());

is('a key this page does not own is carried through', merged.something_else, { kept: true });
is('a flag on the stored slot is kept', merged.welcome_greeting.override, true);
is('the form still wins on the five fields it owns', merged.welcome_greeting.value, 'asha-welcome.wav');
is('and on the label', merged.welcome_greeting.label, 'Asha welcome');

/* ── Empty / default state ───────────────────────────────────────────────── */

const blank = buildPersonalGreetingsPayload({}, {});
for (const slot of GREETING_SLOT_KEYS) {
  ok(`empty form: ${slot} is present rather than missing`, Object.prototype.hasOwnProperty.call(blank, slot));
  is(`empty form: ${slot} names no recording`, blank[slot].value, undefined);
}

is('an empty form does not invent an enabled slot', blank.welcome_greeting.enabled, undefined);

/* A record stored as JSON text, which is how some servers return it. */
const fromText = buildPersonalGreetingsPayload('{"something_else":{"kept":true}}', form());
is('a JSON-text record is parsed, not discarded', fromText.something_else, { kept: true });

is('unparseable text is treated as an empty record', parseGreetings('not json'), {});
is('null is treated as an empty record', parseGreetings(null), {});
is('an array is not a record', parseGreetings([1, 2]), {});

/* ── The two stored spellings can disagree, and the form breaks the tie ──── */

const disagreeing = buildPersonalGreetingsPayload(
  {
    welcome_greeting: { enabled: false, value: 'long-name.wav', note: 'long' },
    welcome: { enabled: true, value: 'short-name.wav', note: 'short' },
  },
  form(),
);
is('the long name takes the form value', disagreeing.welcome_greeting.value, 'asha-welcome.wav');
is('the short name takes the same form value', disagreeing.welcome.value, 'asha-welcome.wav');
is('each keeps its own extra keys', disagreeing.welcome_greeting.note, 'long');
is('including the other one', disagreeing.welcome.note, 'short');

/* ── Stale / concurrent save ─────────────────────────────────────────────── */

ok(
  'building twice from the same input gives the same body',
  JSON.stringify(buildPersonalGreetingsPayload(stored, form())) ===
    JSON.stringify(buildPersonalGreetingsPayload(stored, form())),
);

const storedCopy = JSON.parse(JSON.stringify(stored));
buildPersonalGreetingsPayload(storedCopy, form());
is('the loaded record is never mutated', storedCopy, stored);

/* ── greetingSlotValue on its own ────────────────────────────────────────── */

is('a slot missing from the form yields undefineds, not a throw', greetingSlotValue('ring_tone', {}), {
  enabled: undefined,
  label: undefined,
  value: undefined,
  uuid: undefined,
  is_default: undefined,
});

console.log(`personal-greetings-payload: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
