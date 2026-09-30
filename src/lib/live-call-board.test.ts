import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENDED_MEMORY_MS,
  SEEN_AT,
  rememberEndedCall,
  isAuthoritativeSnapshot,
  isSameLiveCall,
  reconcileLiveCallSnapshot,
  touchLiveCall,
  withCallParties,
} from './live-call-board';

const T0 = 1_760_000_000_000;

/* Shapes copied from a live capture on 15 Sep 2026 (tenant 1789463569780):
   an outbound browser call, its events, and the switch snapshot row format. */
const startEvent = {
  type: 'call-start',
  status: 'connecting',
  call_uuid: 'e32e64d9-6080-4ccf-8a85-0bc256ab7be8',
  b_leg_uuid: null,
  sip_call_id: '0ecafc83-0903-4d78-ab8f-8824d4bcef51',
  direction: 'outbound',
  call_type: 'outbound',
  caller_number: '+17867056213',
  called_number: '919079296316',
  agent_extension: '',
  from: { name: '+17867056213', number: '+17867056213' },
  to: { name: 'Unknown Contact', number: '919079296316' },
};
const switchRow = {
  call_uuid: 'e32e64d9-6080-4ccf-8a85-0bc256ab7be8',
  b_leg_uuid: '',
  sip_call_id: '0ecafc83-0903-4d78-ab8f-8824d4bcef51',
  caller_number: '+17867056213',
  called_number: '919079296316',
  direction: 'outbound',
  call_type: 'outbound',
  domain: '1789463569780.mycountrymobile.com',
  status: 'connecting',
  source: 'tracked',
};

test('a campaign-only (unverified) snapshot never wipes calls the events put on the board', () => {
  const board = [touchLiveCall(startEvent, T0)];
  const next = reconcileLiveCallSnapshot(board, [], { authoritative: false, now: T0 + 60_000 });
  assert.equal(next, board, 'unchanged, same array');
});

test('a verified switch snapshot removes a call nothing has confirmed for the grace period', () => {
  const board = [touchLiveCall(startEvent, T0)];
  const next = reconcileLiveCallSnapshot(board, [], { authoritative: true, now: T0 + 9_000 });
  assert.equal(next.length, 0);
});

test('a verified switch snapshot does not remove a call that started a moment ago', () => {
  const board = [touchLiveCall(startEvent, T0)];
  const next = reconcileLiveCallSnapshot(board, [], { authoritative: true, now: T0 + 2_000 });
  assert.equal(next.length, 1);
});

test('a call already in progress when the screen opens appears from the snapshot, with From and To', () => {
  const next = reconcileLiveCallSnapshot([], [switchRow], { authoritative: true, now: T0 });
  assert.equal(next.length, 1);
  assert.equal(next[0].from.number, '+17867056213');
  assert.equal(next[0].to.number, '919079296316');
  assert.equal(next[0][SEEN_AT], T0);
});

test('the snapshot keeps a call alive and refreshes its confirmation time', () => {
  const board = [touchLiveCall(startEvent, T0)];
  const next = reconcileLiveCallSnapshot(board, [switchRow], { authoritative: true, now: T0 + 30_000 });
  assert.equal(next.length, 1);
  assert.equal(next[0][SEEN_AT], T0 + 30_000);
  /* ...so a later snapshot within grace of THAT still keeps it */
  const later = reconcileLiveCallSnapshot(next, [], { authoritative: true, now: T0 + 33_000 });
  assert.equal(later.length, 1);
});

test('a coarse snapshot status never moves a call backwards', () => {
  const answered = touchLiveCall({ ...startEvent, status: 'answered', agent_extension: '1000' }, T0);
  const next = reconcileLiveCallSnapshot([answered], [{ ...switchRow, status: 'connecting' }], {
    authoritative: true,
    now: T0 + 1000,
  });
  assert.equal(next[0].status, 'answered');
  assert.equal(next[0].agent_extension, '1000', 'an empty snapshot value never erases');
});

test('the snapshot may move a call forward and name the agent', () => {
  const ringing = touchLiveCall({ ...startEvent, status: 'ringing' }, T0);
  const next = reconcileLiveCallSnapshot(
    [ringing],
    [{ ...switchRow, status: 'answered', agent_extension: '2544', answered_time: '2026-09-15T11:20:28Z' }],
    { authoritative: true, now: T0 + 1000 },
  );
  assert.equal(next[0].status, 'answered');
  assert.equal(next[0].agent_extension, '2544');
  assert.equal(next[0].answered_time, '2026-09-15T11:20:28Z');
});

test('hold and unhold go both ways', () => {
  const held = touchLiveCall({ ...startEvent, status: 'on_hold' }, T0);
  const next = reconcileLiveCallSnapshot([held], [{ ...switchRow, status: 'answered' }], {
    authoritative: true,
    now: T0 + 1000,
  });
  assert.equal(next[0].status, 'answered');
});

test('conference rows are left to their own events', () => {
  const conf = touchLiveCall({ call_uuid: 'conf-1', call_type: 'conference', status: 'answered' }, T0);
  const next = reconcileLiveCallSnapshot([conf], [], { authoritative: true, now: T0 + 60_000 });
  assert.equal(next.length, 1);
});

test('a queue call keyed on the agent leg matches the snapshot row keyed on the caller', () => {
  const agentLegRow = touchLiveCall({ b_leg_uuid: '606953bb-824c', status: 'answered' }, T0);
  const callerRow = { call_uuid: '87f7325c-bfb0', b_leg_uuid: '606953bb-824c', status: 'answered' };
  assert.equal(isSameLiveCall(agentLegRow, callerRow), true);
  const next = reconcileLiveCallSnapshot([agentLegRow], [callerRow], { authoritative: true, now: T0 + 60_000 });
  assert.equal(next.length, 1, 'merged, not duplicated and not dropped');
  assert.equal(next[0].call_uuid, '87f7325c-bfb0');
});

test('two different calls are never merged', () => {
  const other = { ...switchRow, call_uuid: '7f107e3b-a8ca', sip_call_id: '2222bedf-9ee7' };
  const next = reconcileLiveCallSnapshot([touchLiveCall(startEvent, T0)], [other], {
    authoritative: false,
    now: T0 + 1000,
  });
  assert.equal(next.length, 2);
});

test('withCallParties follows the switch publisher for inbound calls', () => {
  const row = withCallParties({ direction: 'inbound', caller_number: '15155814131', agent_extension: '' });
  assert.equal(row.from.name, 'Unknown Contact');
  assert.equal(row.from.number, '15155814131');
  assert.equal(row.to.number, 'Waiting for Agent');
});

test('only the switch source with verified true is authoritative', () => {
  assert.equal(isAuthoritativeSnapshot({ data: { source: 'switch', verified: true, result: [] } }), true);
  assert.equal(isAuthoritativeSnapshot({ data: { source: 'switch', verified: false, result: [] } }), false);
  assert.equal(isAuthoritativeSnapshot({ data: { result: [] } }), false, "campaign-api's live_calls answer");
});

test('a snapshot taken while the switch tears a call down does not bring it back', () => {
  /* 15 Sep capture: call-end at 11:42:49, the switch still listed the call at 11:42:53. */
  const ended = rememberEndedCall([], { ...startEvent, type: 'call-end', status: 'hangup' }, T0);
  const next = reconcileLiveCallSnapshot([], [switchRow], { authoritative: true, now: T0 + 4000, recentlyEnded: ended });
  assert.equal(next.length, 0);
});

test('the hang-up memory expires, so a reused id is not hidden for ever', () => {
  const ended = rememberEndedCall([], startEvent, T0);
  const next = reconcileLiveCallSnapshot([], [switchRow], {
    authoritative: true,
    now: T0 + ENDED_MEMORY_MS + 1,
    recentlyEnded: ended,
  });
  assert.equal(next.length, 1);
  assert.equal(rememberEndedCall(ended, null as any, T0 + ENDED_MEMORY_MS + 1).length, 0);
});

test('a call-end that never reached the browser is taken off by the next verified snapshot', () => {
  /* 15 Sep capture: 3 of 38 call events went out with no tenant and reached nobody. */
  const board = [touchLiveCall({ ...startEvent, status: 'answered' }, T0)];
  const next = reconcileLiveCallSnapshot(board, [], { authoritative: true, now: T0 + 60_000 });
  assert.equal(next.length, 0);
});
