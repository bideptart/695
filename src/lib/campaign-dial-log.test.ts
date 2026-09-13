import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDialLogRows, mmss, type DialLogRow } from './campaign-dial-log';

const NOW = 1_760_000_000_000;

const dialing = {
  key: 'call-1',
  status: 'dialing',
  contactName: 'Owner test 3',
  phone: '+919824540215',
  dialedAt: NOW - 4000,
  attempt: 2,
  maxAttempts: 3,
};

test('mmss formats talk time the way the board reads it', () => {
  assert.equal(mmss(29), '0:29');
  assert.equal(mmss(0), '0:00');
  assert.equal(mmss(125), '2:05');
});

test('one call is one row that moves through its lifecycle in place', () => {
  let rows = mergeDialLogRows({ calls: [dialing], now: NOW });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'Calling');
  assert.equal(rows[0].done, false);
  assert.equal(rows[0].elapsedSec, 4);

  rows = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ringing', ringingAt: NOW - 3000 }],
    previous: rows,
    now: NOW,
  });
  assert.equal(rows.length, 1, 'still one row, not a second entry');
  assert.equal(rows[0].label, 'Ringing');
  assert.equal(rows[0].elapsedSec, 3);

  rows = mergeDialLogRows({
    calls: [{ ...dialing, status: 'answered', ringingAt: NOW - 9000, answeredAt: NOW - 2000 }],
    previous: rows,
    now: NOW,
  });
  assert.equal(rows[0].label, 'Answered');
  assert.match(rows[0].detail, /waiting for a free agent/);

  rows = mergeDialLogRows({
    calls: [
      {
        ...dialing,
        status: 'offering',
        answeredAt: NOW - 5000,
        agentName: 'Sushil',
      },
    ],
    previous: rows,
    now: NOW,
  });
  assert.equal(rows[0].label, 'Offering');
  assert.match(rows[0].detail, /ringing Sushil/);

  rows = mergeDialLogRows({
    calls: [{ ...dialing, status: 'talking', bridgedAt: NOW - 11000, agentName: 'Sushil' }],
    previous: rows,
    now: NOW,
  });
  assert.equal(rows[0].label, 'Connected');
  assert.equal(rows[0].elapsedSec, 11, 'a live row shows how long it has been live');
  assert.equal(rows[0].done, false);
});

test('a completed call states its conclusion with agent and talk time', () => {
  const rows = mergeDialLogRows({
    calls: [
      {
        ...dialing,
        status: 'ended',
        outcome: 'ANSWERED',
        bridgedAt: NOW - 40000,
        endedAt: NOW - 11000,
        talkSec: 29,
        agentName: 'Sushil',
      },
    ],
    now: NOW,
  });
  assert.equal(rows[0].phase, 'done');
  assert.equal(rows[0].label, 'Completed');
  assert.equal(rows[0].done, true);
  assert.equal(rows[0].elapsedSec, null, 'a finished row never ticks');
  assert.match(rows[0].detail, /with Sushil/);
  assert.match(rows[0].detail, /talk 0:29/);
});

test('every other conclusion is stated plainly with its reason', () => {
  const end = (extra: Record<string, unknown>) =>
    mergeDialLogRows({
      calls: [{ ...dialing, status: 'ended', endedAt: NOW, ...extra }],
      now: NOW,
    })[0];

  const abandoned = end({ outcome: 'ABANDONED' });
  assert.equal(abandoned.label, 'Abandoned');
  assert.match(abandoned.detail, /no agent was free in time/);

  const failed = end({ outcome: 'FAILED', hangupCause: 'NORMAL_TEMPORARY_FAILURE' });
  assert.equal(failed.label, 'Failed');
  assert.match(failed.detail, /the carrier refused — NORMAL_TEMPORARY_FAILURE/);
  assert.match(failed.detail, /attempt 2\/3/);

  const noAnswer = end({ outcome: 'NO_ANSWER', ringingAt: NOW - 30000 });
  assert.equal(noAnswer.label, 'No answer');
  assert.match(noAnswer.detail, /rang 30 s/);

  assert.equal(end({ outcome: 'MACHINE' }).label, 'Machine');
  assert.equal(end({ outcome: 'BUSY' }).label, 'Busy');
});

test('an ended call with nothing to show for it is not dressed up as completed', () => {
  const row = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', endedAt: NOW, hangupCause: 'NO_ROUTE_DESTINATION' }],
    now: NOW,
  })[0];
  assert.equal(row.label, 'Ended');
  assert.match(row.detail, /NO_ROUTE_DESTINATION/);
});

test('a finished row survives the engine dropping the call from the board', () => {
  const finished = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', outcome: 'ANSWERED', talkSec: 29, endedAt: NOW - 30000 }],
    now: NOW,
  });
  /* Twenty seconds later the engine has pruned it; the board pushes nothing. */
  const after = mergeDialLogRows({ calls: [], previous: finished, now: NOW });
  assert.equal(after.length, 1);
  assert.equal(after[0].label, 'Completed');
});

test('a late board cannot walk a finished row back to in progress', () => {
  const finished = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', outcome: 'NO_ANSWER', endedAt: NOW - 5000 }],
    now: NOW,
  });
  const after = mergeDialLogRows({ calls: [dialing], previous: finished, now: NOW });
  assert.equal(after[0].label, 'No answer');
  assert.equal(after[0].done, true);
});

test('losing the live feed stops an unfinished row from claiming a state', () => {
  const live = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ringing', ringingAt: NOW - 3000 }],
    now: NOW,
  });
  const lost = mergeDialLogRows({ calls: [], previous: live, now: NOW, liveFresh: false });
  assert.equal(lost[0].phase, 'unknown');
  assert.equal(lost[0].label, 'Not known here');
  assert.equal(lost[0].elapsedSec, null);
});

test('losing the live feed leaves finished rows exactly as they were', () => {
  const live = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', outcome: 'ANSWERED', talkSec: 12, endedAt: NOW }],
    now: NOW,
  });
  const lost = mergeDialLogRows({ calls: [], previous: live, now: NOW, liveFresh: false });
  assert.equal(lost[0].label, 'Completed');
});

test('a skipped lead gets its own row and says why', () => {
  const rows = mergeDialLogRows({
    calls: [],
    events: [
      {
        ts: NOW - 1000,
        kind: 'skip',
        contactName: 'Lead Z',
        phone: '+911111111111',
        detail: 'on the do-not-call list',
      },
    ],
    now: NOW,
  });
  assert.equal(rows[0].label, 'Skipped');
  assert.equal(rows[0].detail, 'on the do-not-call list');
  assert.equal(rows[0].done, true);
});

test('an end event recovers a call the page never saw, but never duplicates one it did', () => {
  const endEvent = {
    ts: NOW - 2000,
    kind: 'end',
    contactName: 'Owner test 3',
    phone: '+919824540215',
    outcome: 'ABANDONED',
    detail: 'answered, no agent was free in time',
  };

  const fresh = mergeDialLogRows({ calls: [], events: [endEvent], now: NOW });
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].label, 'Abandoned');

  const withCall = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', outcome: 'ABANDONED', endedAt: NOW - 2000 }],
    events: [endEvent],
    now: NOW,
  });
  assert.equal(withCall.length, 1, 'the call row already tells this story');
  assert.equal(withCall[0].key, 'call-1');
});

test('rows come back newest first and are capped', () => {
  const calls = Array.from({ length: 70 }, (_, index) => ({
    key: `c${index}`,
    status: 'ended',
    outcome: 'NO_ANSWER',
    phone: `+9198000000${String(index).padStart(2, '0')}`,
    dialedAt: NOW - index * 1000,
    endedAt: NOW - index * 1000 + 500,
  }));
  const rows: DialLogRow[] = mergeDialLogRows({ calls, now: NOW });
  assert.equal(rows.length, 60);
  assert.equal(rows[0].key, 'c0');
  assert.ok(rows[0].ts > rows[1].ts);
});
