import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  callbackRequirement,
  callbackZone,
  isCallbackDisposition,
  timeInZone,
} from './campaign-callback';

test('the outcomes that promise another call are recognised', () => {
  for (const name of [
    'Call Back Later',
    'Callback',
    'call-back requested',
    'Ring back tomorrow',
    'Call again next week',
    'Call later',
    'Reschedule',
    'Re-scheduled',
    'Follow up',
    'Follow-up call',
  ]) {
    assert.equal(isCallbackDisposition(name), true, name);
  }
});

test('outcomes that only ask for a retry are NOT treated as a promise', () => {
  /* campaign-api's RETRY_DISPOSITION_PATTERN covers all of these; this one
     must not, or every unanswered call would demand a date. */
  for (const name of [
    'Busy',
    'No Answer',
    'Voicemail',
    'Answering machine',
    'Hung up',
    'Dropped',
    'Wrong time',
    'Not interested',
    'Interested',
    'Sale',
    'Do not call',
    '',
    null,
    undefined,
  ]) {
    assert.equal(isCallbackDisposition(name), false, String(name));
  }
});

test('a word that merely contains "back" is not a callback', () => {
  assert.equal(isCallbackDisposition('Fallback number'), false);
  assert.equal(isCallbackDisposition('Backlog'), false);
});

test('a non-callback outcome needs nothing', () => {
  const verdict = callbackRequirement({ dispositionName: 'Interested' });
  assert.deepEqual(verdict, { required: false, satisfied: true, message: '' });
});

test('a callback outcome with no date is refused, and says what to do', () => {
  const verdict = callbackRequirement({ dispositionName: 'Call Back Later' });
  assert.equal(verdict.required, true);
  assert.equal(verdict.satisfied, false);
  assert.match(verdict.message, /Call Back Later/);
  assert.match(verdict.message, /Schedule Callback/);
});

test('a callback outcome with a future date is satisfied', () => {
  const now = new Date('2026-09-12T10:00:00.000Z');
  const verdict = callbackRequirement({
    dispositionName: 'Call Back Later',
    callbackAt: '2026-09-12T11:30:00.000Z',
    now,
  });
  assert.equal(verdict.satisfied, true);
  assert.equal(verdict.message, '');
});

test('a date already in the past is the plain retry this exists to stop', () => {
  const now = new Date('2026-09-12T10:00:00.000Z');
  const verdict = callbackRequirement({
    dispositionName: 'Call Back Later',
    callbackAt: '2026-09-12T09:00:00.000Z',
    now,
  });
  assert.equal(verdict.satisfied, false);
});

test('epoch milliseconds are accepted as well as an ISO string', () => {
  const now = new Date('2026-09-12T10:00:00.000Z');
  const verdict = callbackRequirement({
    dispositionName: 'Callback',
    callbackAt: now.getTime() + 60_000,
    now,
  });
  assert.equal(verdict.satisfied, true);
});

test('the zone is taken in order and always says where it came from', () => {
  assert.deepEqual(
    callbackZone({ campaignZone: 'Asia/Kolkata', userZone: 'Europe/London', browserZone: 'UTC' }),
    { zone: 'Asia/Kolkata', source: 'campaign' },
  );
  assert.deepEqual(callbackZone({ userZone: 'Europe/London', browserZone: 'UTC' }), {
    zone: 'Europe/London',
    source: 'user',
  });
  assert.deepEqual(callbackZone({ browserZone: 'UTC' }), { zone: 'UTC', source: 'browser' });
  /* No Asia/Kolkata out of nowhere: nothing known means nothing claimed. */
  assert.deepEqual(callbackZone({}), { zone: '', source: 'none' });
});

test('the chosen instant is written in the campaign zone, not the browser one', () => {
  const when = new Date('2026-09-12T12:00:00.000Z');
  assert.equal(timeInZone(when, 'Asia/Kolkata'), '12 Sep 2026, 17:30');
  assert.equal(timeInZone(when, 'America/New_York'), '12 Sep 2026, 08:00');
  assert.equal(timeInZone(null, 'Asia/Kolkata'), '');
  assert.equal(timeInZone(when, 'Not/AZone'), '');
});
