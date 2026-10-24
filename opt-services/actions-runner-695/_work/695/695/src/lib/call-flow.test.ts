/* The number's call flow as a picture of the forwarding form, and back.
   Bundled by tests/run-stage-d.sh; run with node --test. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { addGeoRule, buildFlow, layoutFlow, openBranches, readSlot, setSlot, slotProblem, type FlowForm } from './call-flow';

const base: FlowForm = {
  didName: '+1 (415) 555-0142',
  operationalHours: { type: '24_hours', holidays: [], closed_hour_action: { type: { value: '' }, value: { value: '' } } },
  businessHours: { forwardType: '', forwardValue: { value: '', label: '' } },
  geoRoutes: [],
};

test('a bare number is start → hours with one open branch', () => {
  const flow = buildFlow(base);
  assert.deepEqual(flow.steps.map((s) => s.id), ['number', 'hours']);
  assert.deepEqual(flow.slots.map((s) => s.slot), ['open']);
  assert.equal(flow.steps[1].outs[0].label, 'All calls');
  assert.deepEqual(openBranches(base).map((b) => b.slot), ['open']);
});

test('weekly hours add Closed; each custom day and each location rule is a branch', () => {
  const form: FlowForm = {
    ...base,
    callerId: { enabled: true, value: ['1', '44'] },
    operationalHours: { type: 'weekly', holidays: [{ title: 'Thanksgiving', type: { value: 'MESSAGE' }, value: { value: 'closed.mp3', label: 'Closed' } }, { title: '' }], closed_hour_action: { type: { value: 'VOICEMAIL' }, value: { value: '201', label: 'Sales' } } },
    businessHours: { forwardType: 'QUEUE', forwardValue: { value: 'q1', label: 'Sales queue' } },
    geoRoutes: [{ prefix: '1415', type: 'EXTENSION', value: '204', label: 'Priya' }, { prefix: '', type: '', value: '' }],
  };
  const flow = buildFlow(form);
  assert.deepEqual(flow.steps.filter((s) => s.kind !== 'dest').map((s) => s.id), ['number', 'callerid', 'geo', 'hours']);
  const geo = flow.steps.find((s) => s.id === 'geo')!;
  assert.deepEqual(geo.outs.map((o) => o.label), ['Starts with 1415', 'Rule 2', 'No match']);
  const hours = flow.steps.find((s) => s.id === 'hours')!;
  assert.deepEqual(hours.outs.map((o) => o.label), ['Open', 'Closed', 'Thanksgiving', 'Custom day 2']);
  assert.deepEqual(flow.steps.filter((s) => s.kind === 'dest').map((s) => [s.slot, s.type]), [
    ['geo:0', 'EXTENSION'], ['open', 'QUEUE'], ['closed', 'VOICEMAIL'], ['holiday:0', 'MESSAGE'],
  ]);
  // the chain is linked: number → callerid → geo (No match) → hours
  assert.deepEqual(flow.edges.filter((e) => e.target === 'hours').map((e) => [e.source, e.sourceHandle]), [['geo', 'nomatch']]);
  assert.deepEqual(openBranches(form).map((b) => b.slot), ['geo:1', 'holiday:1']);
  const pos = layoutFlow(flow);
  assert.ok(Object.keys(pos).length === flow.steps.length);
  assert.ok(pos.hours.x > pos.geo.x && pos.geo.x > pos.callerid.x);
});

test('an AI destination carries the switch warning', () => {
  const flow = buildFlow({ ...base, businessHours: { forwardType: 'AI', forwardValue: { value: 'a1', label: 'Front desk' } } });
  assert.match(flow.steps.find((s) => s.slot === 'open')!.warn || '', /cannot hand a call to an AI/);
});

test('setSlot writes the same fields the form writes', () => {
  assert.deepEqual(setSlot(base, 'open', { type: 'EXTENSION', value: '204', label: 'Priya Nair' }), [
    ['callHandling.businessHours.forwardType', 'EXTENSION'],
    ['callHandling.businessHours.forwardValue', { label: 'Priya Nair', value: '204', name: 'Priya Nair', type: 'EXTENSION' }],
  ]);
  assert.deepEqual(setSlot(base, 'closed', { type: 'HANGUP' }), [
    ['settings.operational_hours.closed_hour_action.type', { label: 'Hangup', value: 'HANGUP' }],
    ['settings.operational_hours.closed_hour_action.value', { label: '', value: '' }],
    ['settings.operational_hours.closed_hour_action.enabled', true],
    ['settings.operational_hours.closed_hour_action.personal', false],
  ]);
  const withRule = { ...base, geoRoutes: [{ prefix: '44', type: '', value: '' }] };
  assert.deepEqual(setSlot(withRule, 'geo:0', { type: 'DEPARTMENT', value: 'g1', label: 'UK Sales' }), [
    ['geoRoutes', [{ prefix: '44', type: 'DEPARTMENT', value: 'g1', label: 'UK Sales' }]],
  ]);
  assert.deepEqual(setSlot(base, 'geo:3', { type: 'PHONE', value: '1' }), []);
  assert.deepEqual(addGeoRule(base, '+1 (415)'), [['geoRoutes', [{ prefix: '1415', type: '', value: '', label: '' }]]]);
});

test('a slot is finished when it has what the wizard requires', () => {
  assert.equal(slotProblem({ type: '', value: '', label: '' }), 'Choose where these calls go.');
  assert.equal(slotProblem({ type: 'HANGUP', value: '', label: '' }), null);
  assert.equal(slotProblem({ type: 'PHONE', value: '+1 650 55', label: '' }), 'Phone number must be at least 8 digits.');
  assert.equal(slotProblem({ type: 'PHONE', value: '+1 650 555 0199', label: '' }), null);
  assert.equal(slotProblem({ type: 'VOICEMAIL', value: '', label: '', personal: true }), null);
  assert.equal(slotProblem({ type: 'IVR', value: '', label: '' }), 'Pick the destination.');
  assert.equal(readSlot(base, 'closed').type, '');
});
