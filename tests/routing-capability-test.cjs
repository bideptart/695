#!/usr/bin/env node
/* The rule that decides which closed-hours control an editor may show.
 *
 * D2 was a P0: the queue and department editors hid the legacy
 * `closed_hour_action` picker - the field the live switch actually reads - and
 * showed a `routing_options` control that nothing on 181 reads, with no honesty
 * label. The rule these tests guard is: a working control is never replaced by
 * an inert one, and exactly ONE closed-hours control is ever authoritative.
 */
'use strict';
const assert = require('node:assert/strict');
const {
  closedHoursControls,
  activeClosedHoursControlCount,
  readRoutingOptionsCapability,
  legacyActionFromRouting,
  ROUTING_OPTIONS_PENDING_NOTE,
} = require('./routing-capability.build.cjs');

const results = [];
const test = (name, fn) => {
  try { fn(); results.push([name, true]); console.log(`    PASS  ${name}`); }
  catch (e) { results.push([name, false]); console.log(`    FAIL  ${name}\n          ${e.message}`); }
};

/* --- the capability, read from the server's own contract catalogue -------- */

const catalog = (hours) => ({
  registry_version: 4,
  office_sections: [
    { section: 'recording', allowed_root_keys: ['automatic', 'on_demand'] },
    hours,
  ],
});

console.log('\n  [reading the capability]');

test('an unpatched server reports nothing, and nothing means false', () => {
  assert.equal(readRoutingOptionsCapability(catalog({
    section: 'operational_hours',
    allowed_root_keys: ['type', 'value', 'holidays', 'closed_hour_action'],
  })), false);
});

test('a patched server that lists the key reports true', () => {
  assert.equal(readRoutingOptionsCapability(catalog({
    section: 'operational_hours',
    allowed_root_keys: ['type', 'value', 'holidays', 'closed_hour_action', 'routing_options'],
    capabilities: { routing_options: true },
  })), true);
});

test('the explicit flag wins over the key list when they disagree', () => {
  assert.equal(readRoutingOptionsCapability(catalog({
    section: 'operational_hours',
    allowed_root_keys: ['type', 'routing_options'],
    capabilities: { routing_options: false },
  })), false, 'a server saying "no" must be believed');
});

test('CONTROL the key list alone is enough when there is no explicit flag', () => {
  assert.equal(readRoutingOptionsCapability(catalog({
    section: 'operational_hours',
    allowed_root_keys: ['type', 'routing_options'],
  })), true);
});

test('another section carrying the key does not grant the capability', () => {
  assert.equal(readRoutingOptionsCapability({
    office_sections: [{ section: 'recording', allowed_root_keys: ['routing_options'],
                        capabilities: { routing_options: true } }],
  }), false);
});

[
  ['null', null], ['undefined', undefined], ['a string', 'yes'], ['a number', 1],
  ['an empty object', {}], ['an array', []],
  ['office_sections that is not an array', { office_sections: 'x' }],
  ['a catalogue with no operational_hours', { office_sections: [{ section: 'recording' }] }],
  ['a truthy-but-not-true flag', catalog({ section: 'operational_hours', capabilities: { routing_options: 'yes' } })],
  ['a flag of 1', catalog({ section: 'operational_hours', capabilities: { routing_options: 1 } })],
].forEach(([label, value]) => {
  test(`${label} reads as false`, () => {
    assert.equal(readRoutingOptionsCapability(value), false);
  });
});

/* --- exactly one control ------------------------------------------------- */

console.log('\n  [exactly one closed-hours control, in both states]');

test('capability OFF: the legacy picker is the one control', () => {
  const c = closedHoursControls(false);
  assert.equal(c.legacyPickerVisible, true, 'the working control must stay');
  assert.equal(c.panelReadOnly, true, 'the inert one must not be editable');
  assert.equal(activeClosedHoursControlCount(c), 1);
});

test('capability OFF: nothing writes routing_options', () => {
  assert.equal(closedHoursControls(false).writesRoutingOptions, false);
});

test('capability OFF: the panel carries a label saying why', () => {
  const c = closedHoursControls(false);
  assert.ok(c.panelVisible, 'shown, so the admin can see what is coming');
  assert.ok(c.note.length > 20 && c.note === ROUTING_OPTIONS_PENDING_NOTE);
  assert.match(c.note, /not switched on yet/);
});

test('capability ON: the panel is the one control', () => {
  const c = closedHoursControls(true);
  assert.equal(c.legacyPickerVisible, false);
  assert.equal(c.panelReadOnly, false);
  assert.equal(activeClosedHoursControlCount(c), 1);
});

test('capability ON: the panel writes routing_options AND the legacy field', () => {
  const c = closedHoursControls(true);
  assert.equal(c.writesRoutingOptions, true);
  assert.equal(c.writesLegacyAction, true, 'dual-write, so a switch rollback strands nobody');
});

test('the legacy field is written in BOTH states, so it is never abandoned', () => {
  assert.equal(closedHoursControls(false).writesLegacyAction, true);
  assert.equal(closedHoursControls(true).writesLegacyAction, true);
});

test('CONTROL the two states really are different', () => {
  assert.notDeepEqual(closedHoursControls(true), closedHoursControls(false));
});

/* --- the dual-write ------------------------------------------------------ */

console.log('\n  [the legacy closed_hour_action a save must also write]');

test('a closed half that falls back to voicemail becomes that legacy action', () => {
  const legacy = legacyActionFromRouting({
    closed: { first_action: 'RING_OPERATORS', operators: [],
              fallback: { type: 'VOICEMAIL', value: '2001', label: 'Night mailbox' } },
  });
  assert.deepEqual(legacy, {
    enabled: true, type: 'VOICEMAIL', value: '2001', label: 'Night mailbox',
    type_label: 'Night mailbox', value_label: 'Night mailbox',
  });
});

test('a closed half that plays a menu becomes that menu', () => {
  const legacy = legacyActionFromRouting({
    closed: { first_action: 'MENU', menu: { type: 'IVR', value: 'menu-uuid', label: 'After hours' } },
  });
  assert.equal(legacy.type, 'IVR');
  assert.equal(legacy.value, 'menu-uuid');
});

test('ringing several people has no legacy equivalent, so nothing is invented', () => {
  assert.equal(legacyActionFromRouting({
    closed: { first_action: 'RING_OPERATORS', operators: ['701', '702'], fallback: null },
  }), null, 'the old field holds ONE destination; a guess would be worse than leaving it');
});

[['null', null], ['no closed half', { open: {} }], ['an empty closed half', { closed: {} }],
 ['a destination with no type', { closed: { fallback: { value: '1' } } }],
 ['a destination with no value', { closed: { fallback: { type: 'VOICEMAIL' } } }],
].forEach(([label, value]) => {
  test(`${label} yields no legacy action`, () => {
    assert.equal(legacyActionFromRouting(value), null);
  });
});

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
