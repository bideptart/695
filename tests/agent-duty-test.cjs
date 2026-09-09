/* The duty axis and the company queue settings, as pure functions.
 *
 *   npx esbuild tests/agent-duty.entry.cjs --bundle --platform=node \
 *     --format=cjs --outfile=tests/agent-duty.build.cjs --alias:@=./src
 *   node --test tests/agent-duty-test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('./agent-duty.build.cjs');

const NOW = 1_800_000_000_000;
const duty = (extra = {}) => ({
  user_uuid: 'u-1', extension: '1001', name: 'Ann', duty: 'on_duty', on_call: false,
  reason: '', reason_id: '', since: NOW / 1000 - 90, pending: null,
  no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 2, ...extra,
});

test('missed-call notice: only when the engine has stopped offering calls, with the count', () => {
  assert.equal(lib.missedCallNotice(null), null);
  assert.equal(lib.missedCallNotice(duty()), null);
  assert.equal(lib.missedCallNotice(duty({ no_answer_count: 2, missed_too_many: false })), null);
  assert.equal(
    lib.missedCallNotice(duty({ no_answer_count: 3, missed_too_many: true })),
    'You missed 3 queue calls in a row, so calls are not being offered to you.',
  );
  assert.equal(
    lib.missedCallNotice(duty({ no_answer_count: 1, missed_too_many: true })),
    'You missed 1 queue call in a row, so calls are not being offered to you.',
  );
  assert.equal(lib.dutyTone(duty({ missed_too_many: true })), 'busy', 'the chip goes red');
  assert.equal(typeof lib.INCOMING_UNANSWERED_EVENT, 'string');
  assert.ok(lib.MISSED_REFETCH_DELAY_MS > 0 && lib.MISSED_REFETCH_DELAY_MS < 60_000, 'well inside the 60 s poll');
});

test('duty wording, clock and the soft allowance', () => {
  assert.equal(lib.describeDuty(duty({ duty: 'on_break', reason: 'Lunch' })), 'On break · Lunch');
  assert.equal(lib.describeDuty(duty({ duty: 'off_duty' })), 'Off duty');
  assert.equal(lib.describeDuty(null), 'Off duty');
  assert.equal(lib.describePending(duty({ pending: { duty: 'on_break', reason: 'Lunch', reason_id: 'lunch', source: 'agent' } })), 'next: break · Lunch (after this call)');
  assert.equal(lib.secondsInState(duty(), NOW), 90);
  assert.equal(lib.secondsInState(duty({ since: 0 }), NOW), 0);
  assert.equal(lib.clock(90), '1:30');
  assert.equal(lib.clock(3661), '1:01:01');
  assert.equal(lib.overBy(duty({ duty: 'on_break', since: NOW / 1000 - 35 * 60 }), 30, NOW), 5);
  assert.equal(lib.overBy(duty({ duty: 'on_break', since: NOW / 1000 - 10 * 60 }), 30, NOW), 0);
  assert.equal(lib.overBy(duty({ duty: 'on_duty', since: NOW / 1000 - 90 * 60 }), 30, NOW), 0, 'only a break has an allowance');
});

test('queue section: the grace window is read, clamped and merged without touching other keys', () => {
  assert.equal(lib.QUEUE_SECTION, 'queue');
  assert.equal(lib.readGraceSeconds(undefined), null);
  assert.equal(lib.readGraceSeconds({}), null);
  assert.equal(lib.readGraceSeconds({ disconnect_grace_seconds: '' }), null);
  assert.equal(lib.readGraceSeconds({ disconnect_grace_seconds: 0 }), null);
  assert.equal(lib.readGraceSeconds({ disconnect_grace_seconds: 'x' }), null);
  assert.equal(lib.readGraceSeconds({ disconnect_grace_seconds: 5 }), 15);
  assert.equal(lib.readGraceSeconds({ disconnect_grace_seconds: '120' }), 120);
  assert.equal(lib.readGraceSeconds({ disconnect_grace_seconds: 10 ** 9 }), 86400);

  const merged = lib.mergeQueueSettings({ other_key: { kept: true }, disconnect_grace_seconds: 60 }, { disconnect_grace_seconds: 300 });
  assert.deepEqual(merged, { other_key: { kept: true }, disconnect_grace_seconds: 300 });
  assert.deepEqual(lib.mergeQueueSettings(null, { disconnect_grace_seconds: null }), { disconnect_grace_seconds: null });
  assert.deepEqual(lib.mergeQueueSettings('garbage', { disconnect_grace_seconds: 45 }), { disconnect_grace_seconds: 45 });
  assert.deepEqual(lib.mergeQueueSettings({ a: 1 }, {}), { a: 1 }, 'no key named, nothing changed');

  assert.equal(lib.describeGrace(null), '1 minute');
  assert.equal(lib.describeGrace(45), '45 seconds');
  assert.equal(lib.describeGrace(150), '2 minutes 30 seconds');
  assert.equal(lib.describeGrace(61), '1 minute 1 second');
});
