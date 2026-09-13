import test from 'node:test';
import assert from 'node:assert/strict';

import {
  attemptAgentName,
  attemptDetail,
  attemptResult,
  outcomeGroupOf,
  outcomeWords,
  spokenLength,
} from './campaign-outcome-words';

test('every answered word the server uses reads as Connected', () => {
  for (const word of ['COMPLETED', 'COMPLETE', 'ANSWERED', 'ANSWER', 'SUCCESS', 'answered']) {
    assert.equal(outcomeGroupOf(word), 'connected', word);
  }
  assert.equal(outcomeWords('ANSWERED').label, 'Connected');
  assert.equal(outcomeWords('ANSWERED').tone, 'pos');
});

test('the switch spellings land in the buckets the compliance report uses', () => {
  assert.equal(outcomeGroupOf('NO_USER_RESPONSE'), 'no_answer');
  assert.equal(outcomeGroupOf('NORMAL_CLEARING'), 'no_answer');
  assert.equal(outcomeGroupOf('USER_BUSY'), 'busy');
  assert.equal(outcomeGroupOf('CALL_REJECTED'), 'busy');
  assert.equal(outcomeGroupOf('VOICEMAIL_LEFT'), 'machine');
  assert.equal(outcomeGroupOf('AGENT_ABANDONED'), 'abandoned');
  assert.equal(outcomeGroupOf('DNC'), 'skipped');
});

test('an unknown or missing cause is a failure, never a silent blank', () => {
  assert.equal(outcomeGroupOf('NORMAL_TEMPORARY_FAILURE'), 'failed');
  assert.equal(outcomeGroupOf(''), 'failed');
  assert.equal(outcomeGroupOf(null), 'failed');
  assert.equal(outcomeWords(undefined).label, 'Failed');
});

test('the attempt reads its status first and falls back to the hangup cause', () => {
  assert.equal(attemptResult({ status: 'ANSWERED', hangupCause: 'NORMAL_CLEARING' }).label, 'Connected');
  assert.equal(attemptResult({ status: null, hangupCause: 'USER_BUSY' }).label, 'Busy');
});

test('the agent is named however the writer spelled them', () => {
  assert.equal(attemptAgentName({ agent: [{ name: 'Ada', extension: '1001' }] }), 'Ada (1001)');
  assert.equal(attemptAgentName({ agent: { agentName: 'Ada' } }), 'Ada');
  assert.equal(attemptAgentName({ agent: null, extension: '1002' }), '1002');
  assert.equal(attemptAgentName({ agent: [{ name: '1003', extension: '1003' }] }), '1003');
  assert.equal(attemptAgentName(null), '');
});

test('a connected attempt says who took it, on which queue, for how long', () => {
  const detail = attemptDetail(
    { status: 'ANSWERED', billsec: 80, agent: [{ name: 'Ada', extension: '1001' }] },
    { queueName: 'Sales', attempt: 2, maxAttempts: 3 },
  );
  assert.equal(detail, 'bridged to Ada (1001) on Sales · talked for 1m 20s · attempt 2/3');
});

test('an abandoned attempt says the customer answered and nobody came', () => {
  const detail = attemptDetail({ status: 'AGENT_ABANDONED' }, { attempt: 1, maxAttempts: 3 });
  assert.equal(
    detail,
    'the customer answered and no agent was free, so the call was dropped · attempt 1/3',
  );
});

test('a machine says whether a message was left', () => {
  assert.equal(attemptDetail({ status: 'MACHINE', isVoicemail: false }), 'no message left');
  assert.equal(attemptDetail({ status: 'VOICEMAIL_LEFT', isVoicemail: true }), 'a message was left');
});

test('a failure carries the word the carrier used, because that is what is actionable', () => {
  assert.equal(
    attemptDetail({ status: 'NORMAL_TEMPORARY_FAILURE' }),
    'carrier refused (NORMAL_TEMPORARY_FAILURE)',
  );
});

test('a do-not-call skip says so in plain words', () => {
  assert.equal(attemptDetail({ status: 'DNC' }), 'on the do-not-call list');
});

test('the outgoing number is named when the row carries one', () => {
  assert.equal(
    attemptDetail({ status: 'NO_ANSWER', didNumber: '+12135103420' }),
    'from +12135103420',
  );
});

test('an attempt with no cap shows the try without a total', () => {
  assert.equal(attemptDetail({ status: 'NO_ANSWER' }, { attempt: 4, maxAttempts: 0 }), 'attempt 4');
});

test('call length reads in seconds under a minute and minutes above', () => {
  assert.equal(spokenLength(0), '0s');
  assert.equal(spokenLength(59), '59s');
  assert.equal(spokenLength(60), '1m');
  assert.equal(spokenLength(95), '1m 35s');
});
