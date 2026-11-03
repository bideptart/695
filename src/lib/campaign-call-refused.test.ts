import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callerIdFromHeaders, refusedBeforeRinging, refusedCallMessage } from './campaign-call-refused';

/* The 3 Nov 2026 call: ext 8706 -> +919004583988, refused by the dialplan in
   0.26 s (CALL_REJECTED), browser saw 603 Decline and nothing else. */
const refused = {
  direction: 'outgoing',
  status: 'failed',
  hasAnswered: false,
  sipStatusCode: 603,
  cause: 'Rejected',
};

test('a 603 before any progress is a refusal by our own switch', () => {
  assert.equal(refusedBeforeRinging(refused), true);
  assert.equal(refusedBeforeRinging({ ...refused, sipStatusCode: 403, cause: 'Forbidden' }), true);
  assert.equal(
    refusedBeforeRinging({ ...refused, sipStatusCode: undefined, q850Protocol: 'Q.850', q850Cause: 21, cause: '' }),
    true,
  );
});

test('a customer who declines after their phone rang is not a refusal', () => {
  assert.equal(refusedBeforeRinging({ ...refused, hasAlerting: true }), false);
  assert.equal(refusedBeforeRinging({ ...refused, hadEarlyMedia: true }), false);
});

test('no-answer, busy, answered, incoming are never a refusal', () => {
  assert.equal(refusedBeforeRinging({ ...refused, sipStatusCode: 480, cause: 'Unavailable' }), false);
  assert.equal(refusedBeforeRinging({ ...refused, sipStatusCode: 486, cause: 'Busy' }), false);
  assert.equal(refusedBeforeRinging({ ...refused, hasAnswered: true }), false);
  assert.equal(refusedBeforeRinging({ ...refused, direction: 'incoming' }), false);
  assert.equal(refusedBeforeRinging({ ...refused, status: 'ringing' }), false);
  assert.equal(refusedBeforeRinging(null), false);
});

test('the caller ID is read off the call headers', () => {
  assert.equal(
    callerIdFromHeaders(['X-CampaignUuid: abc', 'X-CallerId: +16592427181', 'X-Other: 1']),
    '+16592427181',
  );
  assert.equal(callerIdFromHeaders(['x-callerid:+447700900123 ']), '+447700900123');
  assert.equal(callerIdFromHeaders(undefined), '');
  assert.equal(callerIdFromHeaders([]), '');
});

test('an Indian lead on a US caller ID names the calling-other-countries rule', () => {
  const message = refusedCallMessage({ dialled: '+919004583988', callerId: '+16592427181' });
  assert.equal(message.abroad, true);
  assert.match(message.title, /refused this call before it rang/);
  assert.match(message.detail, /India/);
  assert.match(message.detail, /United States/);
  assert.match(message.detail, /Calling other countries/);
  assert.match(message.detail, /no attempt was counted/);
});

test('same country, or an unknown caller ID, gives the general wording', () => {
  const same = refusedCallMessage({ dialled: '+12135103420', callerId: '+16592427181' });
  assert.equal(same.abroad, false);
  assert.match(same.detail, /blocked or not allowed/);
  const unknown = refusedCallMessage({ dialled: '+919004583988', callerId: '' });
  assert.equal(unknown.abroad, false);
});
