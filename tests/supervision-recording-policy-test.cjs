/* CA-B6: five company policy fields, gated by ENFORCEMENT. Both directions —
 * a 'none' field renders disabled and its save is refused; a 'live' field
 * renders enabled and its save is allowed — are tested explicitly, because
 * flipping one field's status is meant to be a one-line change and this is
 * the test that proves it is the ONLY change a lane has to make.
 */

const assert = require('assert');
const {
  SUPERVISION_FIELD_KEYS,
  SUPERVISION_VISIBLE_FIELD_KEYS,
  FIELD_ENFORCEMENT,
  FIELD_DEFAULTS,
  isEnforced,
  enforcementNote,
  supervisionFieldRenderMode,
  supervisionFieldSaveGate,
  supervisionSaveGateForFields,
  readSupervisionValue,
  writeSupervisionField,
  resolveSupervisionField,
  EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC,
} = require('./supervision-recording-policy.build.cjs');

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

/* ---- 1. Every field ships 'none' today, and the registry is honest ------- */

SUPERVISION_FIELD_KEYS.forEach((key) => {
  is(`${key}: ships enforcement 'none'`, FIELD_ENFORCEMENT[key].status, 'none');
  ok(`${key}: names who will honour it`, typeof FIELD_ENFORCEMENT[key].by === 'string' && FIELD_ENFORCEMENT[key].by.length > 0);
  is(`${key}: not enforced today`, isEnforced(key), false);
});

is('exactly one field is hidden (the pause control does not exist)',
  SUPERVISION_FIELD_KEYS.filter((key) => FIELD_ENFORCEMENT[key].hidden).sort(),
  ['recording_pause_allowed']);

is('the visible list is every field except the hidden one',
  SUPERVISION_VISIBLE_FIELD_KEYS.sort(),
  SUPERVISION_FIELD_KEYS.filter((k) => k !== 'recording_pause_allowed').sort());

/* ---- 2. Render mode: both directions, from the registry, not hard-coded -- */

is('recording_pause_allowed: not visible at all (hidden)',
  supervisionFieldRenderMode('recording_pause_allowed'),
  { visible: false, editable: false, note: '' });

['barge_announce', 'recording_direction', 'recording_on_conference', 'external_transfer_scope'].forEach((key) => {
  const mode = supervisionFieldRenderMode(key);
  ok(`${key}: visible while unenforced`, mode.visible === true);
  ok(`${key}: NOT editable while unenforced`, mode.editable === false);
  is(`${key}: carries the exact honesty sentence`, mode.note, enforcementNote(key));
  ok(`${key}: the sentence names the consumer`, mode.note.includes(FIELD_ENFORCEMENT[key].by));
});

/* THE CONTROL for the render-mode function: flip a synthetic enforcement to
   'live' (without touching the real registry) and prove the SAME function
   answers the other way — this is the "one-line change" a lane makes. */
const LIVE = { status: 'live', by: 'a real consumer' };
is('a live field renders editable, with no note',
  supervisionFieldRenderMode('barge_announce', LIVE),
  { visible: true, editable: true, note: '' });
is('a live field is reported enforced',
  isEnforced('barge_announce', LIVE),
  true);
/* hidden still wins over status: a field whose capability does not exist is
   never shown, whatever its status claims. */
is('hidden still hides a field even if its status were flipped to live',
  supervisionFieldRenderMode('recording_pause_allowed', { status: 'live', by: 'x', hidden: true }),
  { visible: false, editable: false, note: '' });

/* ---- 3. The save gate: both directions ------------------------------------ */

SUPERVISION_FIELD_KEYS.forEach((key) => {
  is(`${key}: save refused while unenforced`, supervisionFieldSaveGate(key), { code: 'not-enforced', field: key });
});
is('a live field is not refused', supervisionFieldSaveGate('barge_announce', LIVE), null);

/* A save touching several fields is refused whole, at the FIRST unenforced
   field, never partially — so a company can never end up with some fields
   persisted and others silently dropped from the same click. */
is('a multi-field save is refused at the first unenforced field',
  supervisionSaveGateForFields(['barge_announce', 'recording_direction']),
  { code: 'not-enforced', field: 'barge_announce' });
is('an empty save has nothing to refuse', supervisionSaveGateForFields([]), null);

/* ---- 4. Reading and writing the stored node, independent of enforcement -- */

is('reading an empty settings blob gives no stored value', readSupervisionValue({}, 'barge_announce'), undefined);
is('reading a missing settings blob gives no stored value', readSupervisionValue(null, 'barge_announce'), undefined);

const written = writeSupervisionField({}, 'barge_announce', { apply: true, locked: true, value: 'silent' });
is('writing sets the value', readSupervisionValue(written, 'barge_announce'), 'silent');
is('writing sets apply/locked/override together, legacy-compatible',
  written.barge_announce,
  { apply: true, locked: true, override: true, value: 'silent' });

/* Writing one field must not disturb a sibling key already on the blob. */
const withSibling = { recording: { apply: true, locked: false, override: true, automatic: { enabled: true } } };
const afterWrite = writeSupervisionField(withSibling, 'recording_direction', { apply: false, locked: false, value: 'inbound' });
is('a sibling key survives untouched', afterWrite.recording, withSibling.recording);
is('the new field is set beside it', readSupervisionValue(afterWrite, 'recording_direction'), 'inbound');

/* Writing preserves other keys already on the SAME field's node (defence in
   depth, matching writeRuleFlags's own rule). */
const nodeWithExtra = { barge_announce: { some_future_key: 'kept' } };
const afterExtra = writeSupervisionField(nodeWithExtra, 'barge_announce', { apply: true, locked: false, value: 'announce' });
is('an unrelated key on the same node survives', afterExtra.barge_announce.some_future_key, 'kept');

/* apply=false, locked=true is the "lock, no value" combination; override must
   still mirror `apply` (the documented, safer half — see company-rule-flags.ts). */
const lockedNoApply = writeSupervisionField({}, 'external_transfer_scope', { apply: false, locked: true, value: 'company' });
is('lock-without-apply mirrors apply into override', lockedNoApply.external_transfer_scope.override, false);

/* ---- 5. Resolution: the shipped default applies the moment nothing else has set one ---- */

Object.keys(FIELD_DEFAULTS).forEach((key) => {
  const resolution = resolveSupervisionField(key, {});
  is(`${key}: with nothing stored, resolves to the shipped default`, resolution.effectiveValue, FIELD_DEFAULTS[key]);
  is(`${key}: source is 'default' with nothing stored`, resolution.resolved.source, 'default');
  is(`${key}: enforcement is read straight from the registry`, resolution.enforcement, FIELD_ENFORCEMENT[key]);
});

/* A company value, once stored, wins over the shipped default — resolution is
   independent of enforcement, so the value a future consumer will honour is
   already correct today. */
const companyBargeSilent = writeSupervisionField({}, 'barge_announce', { apply: true, locked: false, value: 'silent' });
const resolvedSilent = resolveSupervisionField('barge_announce', { company: companyBargeSilent });
is('a stored company value overrides the default', resolvedSilent.effectiveValue, 'silent');
is('and its source is company', resolvedSilent.resolved.source, 'company');

/* barge_announce specifically: the safe default is 'announce', not 'silent'. */
is('barge_announce default is the announcing one, not silent', FIELD_DEFAULTS.barge_announce, 'announce');

/* ---- 6. The external_transfer_scope router spec is documented, not silent */

ok('the router spec names the function and line it would change',
  EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC.includes('external_transfer_allowed') &&
  EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC.includes('4206'));

console.log(`supervision-recording-policy: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
