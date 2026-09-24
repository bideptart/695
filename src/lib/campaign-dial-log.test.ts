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

  /* Was "Failed" with the SIP cause after it. Half of the engine's FAILED
     bucket is the phone network refusing to carry the call, which never rang
     the lead; a red "Failed" beside a contact's name said the opposite.
     15 Sep 2026, lane dialer-truth. */
  const failed = end({ outcome: 'FAILED', hangupCause: 'NORMAL_TEMPORARY_FAILURE' });
  assert.equal(failed.label, 'Network refused');
  assert.equal(failed.tone, 'warn');
  assert.match(failed.detail, /phone network/i);
  assert.match(failed.detail, /not the lead/i);
  assert.ok(!failed.detail.includes('NORMAL_TEMPORARY_FAILURE'));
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
  /* The cause is a carrier one and used to print raw. It now reads as words. */
  assert.match(row.detail, /phone network/i);
  assert.ok(!row.detail.includes('NO_ROUTE_DESTINATION'));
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

/* ── quiet log ─────────────────────────────────────────────────────────── */

import { quietDialLogRows } from './campaign-dial-log';

const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16) + 'Z';

test('a held contact says why and until when, in the calling-hours words', () => {
  const rows = quietDialLogRows({
    mode: 'PREVIEW',
    running: true,
    now: NOW,
    clock,
    leads: { total: 3, due: 0, future: 3 },
    agents: { total: 1, idle: 1 },
    contacts: [
      {
        _id: 'a',
        contactName: 'Owner test 1',
        contactNumber: '+919824540215',
        requestStatus: 'SCHEDULED',
        startExecutionDate: new Date(NOW + 3 * 3600_000).toISOString(),
        dialerHeldReason: 'IN allows calls 7:00-22:00.',
      },
    ],
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, 'Held');
  assert.equal(rows[0].tone, 'warn');
  assert.equal(rows[0].contactName, 'Owner test 1');
  assert.equal(rows[0].detail, 'Out of calling hours - IN allows calls 7:00-22:00 · until ' + clock(NOW + 3 * 3600_000));
  assert.equal(rows[1].label, 'Waiting');
  assert.match(rows[1].detail, /Nothing is due now\. 3 contacts held for later/);
});

test('do-not-call and no-consent contacts are skipped rows, not held rows', () => {
  const rows = quietDialLogRows({
    mode: 'PROGRESSIVE',
    running: true,
    now: NOW,
    leads: { total: 2, due: 0, future: 0 },
    agents: { total: 1, idle: 1 },
    contacts: [
      { _id: 'd', contactNumber: '+15551', requestStatus: 'SCHEDULED', isDnc: true },
      { _id: 'c', contactNumber: '+15552', requestStatus: 'NO_CONSENT' },
    ],
  });
  assert.deepEqual(rows.map((r) => [r.label, r.tone]), [['Skipped', 'crit'], ['Skipped', 'warn'], ['All worked', 'pos']]);
  assert.match(rows[0].detail, /do-not-call/);
  assert.match(rows[1].detail, /consent/);
});

test('a contact that is simply due, or already dialled, is not a reason row', () => {
  const rows = quietDialLogRows({
    mode: 'PROGRESSIVE',
    running: true,
    now: NOW,
    leads: { total: 2, due: 1, future: 0 },
    agents: { total: 1, idle: 1 },
    contacts: [
      { _id: 'due', contactNumber: '+15551', requestStatus: 'SCHEDULED', startExecutionDate: new Date(NOW - 1000).toISOString() },
      { _id: 'done', contactNumber: '+15552', requestStatus: 'COMPLETED', dialerHeldReason: 'stale sentence' },
    ],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'Waiting');
  assert.match(rows[0].detail, /1 contact due now and an agent is free/);
});

test('the closing row names the real blocker: no agent free, preview waits on the agent, not running', () => {
  const contacts: never[] = [];
  const noAgent = quietDialLogRows({ mode: 'PROGRESSIVE', running: true, now: NOW, leads: { total: 5, due: 5 }, agents: { total: 2, idle: 0 }, contacts });
  assert.equal(noAgent[0].tone, 'warn');
  assert.match(noAgent[0].detail, /5 contacts due now but no agent is free/);

  const preview = quietDialLogRows({ mode: 'PREVIEW', running: true, now: NOW, leads: { total: 5, due: 5 }, agents: { total: 1, idle: 0 }, contacts });
  assert.match(preview[0].detail, /an agent takes the next one from their own dialer, and no agent is free/);

  const previewFree = quietDialLogRows({ mode: 'PREVIEW', running: true, now: NOW, leads: { total: 5, due: 5 }, agents: { total: 1, idle: 1 }, contacts });
  assert.equal(previewFree[0].tone, 'neu');
  assert.match(previewFree[0].detail, /own dialer\.$/);

  const paused = quietDialLogRows({ mode: 'PREVIEW', running: false, now: NOW, leads: { total: 5, due: 5 }, contacts });
  assert.equal(paused[0].label, 'Not running');

  const empty = quietDialLogRows({ mode: 'PREVIEW', running: true, now: NOW, leads: { total: 0 }, contacts });
  assert.equal(empty[0].label, 'No contacts');
});

test('a long list folds into one "more" row after the limit', () => {
  const contacts = Array.from({ length: 30 }, (_, i) => ({
    _id: String(i),
    contactNumber: `+9198${i}`,
    requestStatus: 'SCHEDULED',
    startExecutionDate: new Date(NOW + 60_000).toISOString(),
    dialerHeldReason: 'IN allows calls 7:00-22:00.',
  }));
  const rows = quietDialLogRows({ mode: 'PREVIEW', running: true, now: NOW, leads: { total: 30, due: 0, future: 30 }, agents: { idle: 1 }, contacts, limit: 10 });
  assert.equal(rows.length, 12);
  assert.equal(rows[10].label, 'More');
  assert.match(rows[10].detail, /20 more contacts/);
  assert.equal(rows[11].label, 'Waiting');
});

test('the closing row names the lead lists instead of "Unknown"', () => {
  const rows = quietDialLogRows({ mode: 'PREVIEW', running: true, now: NOW, leads: { total: 8, due: 8 }, agents: { idle: 0, total: 4 }, contacts: [], listNames: ['New India Leads', ' Owner test 13 Sep '] });
  assert.equal(rows[0].contactName, 'New India Leads, Owner test 13 Sep');
  const none = quietDialLogRows({ mode: 'PREVIEW', running: true, now: NOW, leads: { total: 8, due: 8 }, contacts: [] });
  assert.equal(none[0].contactName, 'All lead lists');
});

/* ── the network's fault versus the lead's, 15 Sep 2026 ───────────────── */

test('a call recovered from the event feed also says the network refused it', () => {
  /* The browser arrived after the engine had dropped the call from the board,
     so the row is rebuilt from a terminal event. It used to read "Failed". */
  const row = mergeDialLogRows({
    events: [
      {
        kind: 'end',
        ts: NOW - 1000,
        outcome: 'FAILED',
        hangupCause: 'NORMAL_TEMPORARY_FAILURE',
        contactName: 'Asha',
        phone: '+919079296316',
      },
    ],
    now: NOW,
  })[0];
  assert.equal(row.label, 'Network refused');
  assert.equal(row.tone, 'warn');
  assert.match(row.detail, /phone network/i);
});

test('a real failure that is not the network keeps its own honest word', () => {
  const row = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', endedAt: NOW, outcome: 'FAILED', hangupCause: 'UNALLOCATED_NUMBER' }],
    now: NOW,
  })[0];
  assert.equal(row.label, 'Wrong number');
  assert.match(row.detail, /no such number/i);
});

test('a failure nobody can explain says it is not known rather than blaming anyone', () => {
  const row = mergeDialLogRows({
    calls: [{ ...dialing, status: 'ended', endedAt: NOW, outcome: 'FAILED', hangupCause: 'FAILURE' }],
    now: NOW,
  })[0];
  assert.equal(row.label, 'Not known');
  assert.match(row.detail, /does not say/i);
});
