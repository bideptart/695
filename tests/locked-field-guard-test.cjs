/* A locked value must not leave the browser.
 *
 * `POST /api/update-user-setting` replaces the named column outright, so a
 * screen that only greys a control still posts the value behind it. These tests
 * drive the guard the personal screens run before they send.
 *
 * The shapes are the real ones: `call_forwarding` as My Phone builds it, with
 * `incoming_calls.closed_hour_action` — the second place the switch looks for a
 * person's closed-hours destination (dialplan_service.py:2891-2892, read on 181
 * on 21 September 2026) and the one no lock has ever covered.
 */

const {
  asRecord,
  describeRestored,
  guardLockedFields,
} = require('./locked-field-guard.build.cjs');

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

const stored = {
  dnd: false,
  incoming_calls: {
    type: 'sequential',
    closed_hour_action: { enabled: true, type: 'VOICEMAIL', value: '1001', personal: true },
    device_options: [{ type: 'web', status: true }],
  },
  outgoing_calls: { default_caller_id: '441614080000' },
};

/* What the form would send after somebody changed BOTH their ring order (not
   governed) and their closed-hours destination (governed by business_hours). */
const outgoing = {
  dnd: false,
  incoming_calls: {
    type: 'simultaneous',
    closed_hour_action: { enabled: true, type: 'EXTENSION', value: '2002', personal: false },
    device_options: [{ type: 'web', status: true }, { type: 'pstn', status: true }],
  },
  outgoing_calls: { default_caller_id: '441614080000' },
};

const guarded = guardLockedFields(stored, outgoing, [
  { key: 'business_hours', path: 'incoming_calls.closed_hour_action' },
]);

is('the locked destination is put back exactly as stored',
  guarded.value.incoming_calls.closed_hour_action, stored.incoming_calls.closed_hour_action);
is('and the ungoverned ring order still changes',
  guarded.value.incoming_calls.type, 'simultaneous');
is('as do the devices', guarded.value.incoming_calls.device_options.length, 2);
is('the guard names what it put back', guarded.restored, ['business_hours']);
ok('and the person is told, with the rest of the save confirmed',
  describeRestored(guarded.restored, { business_hours: 'opening hours' })
    === 'Everything else was saved. opening hours is set by your company or office, so it was left as it is.');

/* Nothing locked: the payload passes through untouched. */
const open = guardLockedFields(stored, outgoing, []);
is('CONTROL: with nothing locked the payload is unchanged', open.value, outgoing);
is('and nothing is reported as restored', open.restored, []);
is('and there is no sentence to show', describeRestored(open.restored), null);

/* RESTORE, NEVER DELETE, AND NEVER INVENT.
   A person with no stored value for a locked field must end up with no value —
   the key removed, not written as null. A null where the record had no key is a
   change, and the server compares material values. */
const noStored = guardLockedFields(
  { incoming_calls: { type: 'sequential' } },
  outgoing,
  [{ key: 'business_hours', path: 'incoming_calls.closed_hour_action' }],
);
ok('a field the person never had is removed, not nulled',
  Object.prototype.hasOwnProperty.call(noStored.value.incoming_calls, 'closed_hour_action') === false);
is('and the rest of the column survives', noStored.value.incoming_calls.type, 'simultaneous');

/* Nothing stored and nothing outgoing is not a restore at all. */
const neither = guardLockedFields({}, { dnd: true }, [
  { key: 'business_hours', path: 'incoming_calls.closed_hour_action' },
]);
is('a field neither side has is not reported as put back', neither.restored, []);

/* A whole-column lock. The greetings column's voicemail slot is per-path, but a
   feature whose path is '' means the column itself. */
const wholeColumn = guardLockedFields(stored, outgoing, [{ key: 'recording', path: '' }]);
is('a whole-column lock sends the stored column back', wholeColumn.value, stored);
is('and says so', wholeColumn.restored, ['recording']);

/* The guard must not be a way to walk out of the record it is given. */
const unsafe = guardLockedFields(stored, outgoing, [{ key: 'x', path: '__proto__.polluted' }]);
is('an unsafe path is skipped, not applied', unsafe.restored, []);
ok('and nothing was written onto Object.prototype', ({}).polluted === undefined);

/* Columns arrive as encoded text from some readers. */
is('a column held as text is parsed', asRecord('{"a":1}'), { a: 1 });
is('rubbish text is not a record', asRecord('not json'), null);
is('and an array is not a record either', asRecord([1, 2]), null);
const fromText = guardLockedFields(JSON.stringify(stored), outgoing, [
  { key: 'business_hours', path: 'incoming_calls.closed_hour_action' },
]);
is('a stored column held as text still restores correctly',
  fromText.value.incoming_calls.closed_hour_action.value, '1001');

/* A failed read gives `stored` of undefined. The guard must not then invent an
   empty record and call that "what they had" — it puts back nothing, which is
   the same refusal `buildAccountColumnSave` makes one step later. */
const noRecord = guardLockedFields(undefined, outgoing, [
  { key: 'business_hours', path: 'incoming_calls.closed_hour_action' },
]);
ok('with no stored record, the locked field is emptied rather than written',
  Object.prototype.hasOwnProperty.call(noRecord.value.incoming_calls, 'closed_hour_action') === false);

/* Several locked locations at once, and the caller's own object untouched. */
const before = JSON.stringify(outgoing);
guardLockedFields(stored, outgoing, [
  { key: 'business_hours', path: 'incoming_calls.closed_hour_action' },
  { key: 'display_number', path: 'outgoing_calls.default_caller_id' },
]);
is('the form\'s own object is never mutated', JSON.stringify(outgoing), before);

console.log(`locked-field-guard: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
