import test from 'node:test';
import assert from 'node:assert/strict';
import { callerIdFromChoice, dndIsOn, mergeCallForwarding } from './call-forwarding-record';

const stored = {
  forward_calls: { enabled: false, type: 'VOICEMAIL', value: '1000' },
  dnd: true,
  status: 'busy',
  busy_action: { enabled: true, type: 'VOICEMAIL', value: '1000' },
  incoming_calls: {
    enabled: true,
    type: 'sequential',
    device_options: [{ type: 'web', status: true, timeout: '20', value: '1000' }],
    failure_action: { enabled: true, type: 'VOICEMAIL', value: '1000' },
    closed_hour_action: { enabled: true, type: 'EXTENSION', value: '1002' },
  },
  outgoing_calls: { enabled: true, default_caller_id: '15551234567' },
};

test('a dnd-only write (the presence-style shape) keeps every other key', () => {
  const merged = mergeCallForwarding(stored, { dnd: false });
  assert.equal(merged.dnd, false);
  assert.equal(merged.status, 'busy');
  assert.deepEqual(merged.forward_calls, stored.forward_calls);
  assert.deepEqual(merged.busy_action, stored.busy_action);
  assert.deepEqual(merged.incoming_calls, stored.incoming_calls);
  assert.deepEqual(merged.outgoing_calls, stored.outgoing_calls);
});

test('the My Phone write carries dnd as a plain boolean and never touches status', () => {
  const written = {
    forward_calls: { enabled: true, type: 'PHONE', value: '15550001111' },
    dnd: true,
    incoming_calls: { enabled: true, type: 'all', device_options: [], failure_action: { type: 'HANGUP' } },
    busy_action: { enabled: false },
    outgoing_calls: { enabled: false },
  };
  const merged = mergeCallForwarding({ ...stored, dnd: false }, written);
  assert.equal(merged.dnd, true);
  assert.equal(merged.status, 'busy', 'presence is carried through, not posted');
  assert.deepEqual(merged.forward_calls, written.forward_calls);
  /* incoming_calls merges one level down: the after-hours rule this write did
     not list survives, the keys it did list win. */
  assert.deepEqual(merged.incoming_calls.closed_hour_action, stored.incoming_calls.closed_hour_action);
  assert.deepEqual(merged.incoming_calls.failure_action, { type: 'HANGUP' });
  assert.equal(merged.incoming_calls.type, 'all');
});

test('a write without dnd keeps the stored dnd (status-only presence write)', () => {
  const merged = mergeCallForwarding(stored, { status: 'online' });
  assert.equal(merged.dnd, true);
  assert.equal(merged.status, 'online');
  assert.deepEqual(merged.incoming_calls, stored.incoming_calls);
});

test('a write without dnd keeps dnd when the record arrives as JSON text', () => {
  const merged = mergeCallForwarding(JSON.stringify(stored), { outgoing_calls: { enabled: false } });
  assert.equal(merged.dnd, true);
  assert.equal(merged.status, 'busy');
  assert.deepEqual(merged.outgoing_calls, { enabled: false });
});

test('nothing stored: the written keys are the whole record', () => {
  assert.deepEqual(mergeCallForwarding(undefined, { dnd: true }), { dnd: true });
  assert.deepEqual(mergeCallForwarding('not json', { dnd: false }), { dnd: false });
  assert.deepEqual(mergeCallForwarding(null, { status: 'dnd' }), { status: 'dnd' });
});

test('dndIsOn matches the router: true or an enabled block is on, anything else is off', () => {
  assert.equal(dndIsOn(true), true);
  assert.equal(dndIsOn({ enabled: true, type: 'VOICEMAIL' }), true);
  assert.equal(dndIsOn(false), false);
  assert.equal(dndIsOn(undefined), false);
  assert.equal(dndIsOn(null), false);
  assert.equal(dndIsOn('true'), false);
  assert.equal(dndIsOn(1), false);
  assert.equal(dndIsOn('YES'), false);
  assert.equal(dndIsOn({ enabled: false }), false);
  assert.equal(dndIsOn({ enabled: 'yes' }), false);
  assert.equal(dndIsOn([]), false);
});

test('callerIdFromChoice writes the shape the server writes for My Phone: + and 10-14 digits', () => {
  assert.equal(callerIdFromChoice('14155550100'), '+14155550100');
  assert.equal(callerIdFromChoice('+1 (415) 555-0100'), '+14155550100');
  assert.equal(callerIdFromChoice('0044 7700 900123'), '+447700900123');
  assert.equal(callerIdFromChoice(''), null);
  assert.equal(callerIdFromChoice(undefined), null);
  assert.equal(callerIdFromChoice('1234'), null);
  assert.equal(callerIdFromChoice('123456789012345'), null);
});
