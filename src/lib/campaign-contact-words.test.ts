import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTACT_FILTERS,
  attemptsText,
  contactCsvRow,
  contactFilterCount,
  contactHold,
  contactLastResult,
  contactStatus,
  leadLocalZone,
  splitContactName,
} from './campaign-contact-words';

test('every status the record can hold has plain words', () => {
  assert.equal(contactStatus({ requestStatus: 'SCHEDULED' }).label, 'Still to call');
  assert.equal(contactStatus({ requestStatus: 'IN_PROCESS' }).label, 'Being called');
  assert.equal(contactStatus({ requestStatus: 'COMPLETED' }).label, 'Finished');
  assert.equal(contactStatus({ requestStatus: 'ATTEMPT_LIMIT_EXHAUSTED' }).label, 'Attempts used up');
  assert.equal(contactStatus({ requestStatus: 'CALLBACK_SCHEDULED' }).label, 'Callback booked');
  assert.equal(contactStatus({ requestStatus: 'NO_CONSENT' }).label, 'No consent on file');
});

test('the do-not-call flag beats whatever status the record carries', () => {
  assert.equal(contactStatus({ requestStatus: 'SCHEDULED', isDnc: true }).label, 'Do not call');
  assert.equal(contactStatus({ requestStatus: 'COMPLETED', isDnc: true }).tone, 'crit');
});

test('an unrecognised status is still readable, never blank', () => {
  assert.equal(contactStatus({ requestStatus: 'SOME_NEW_STATE' }).label, 'Some new state');
  assert.equal(contactStatus({}).label, 'Unknown');
  assert.equal(contactStatus(null).label, 'Unknown');
});

test('the last result is one sentence, not two fields', () => {
  assert.equal(contactLastResult({ systemDisposition: 'ANSWERED' }), 'Connected');
  assert.equal(
    contactLastResult({ systemDisposition: 'NO_USER_RESPONSE', requestStatus: 'ATTEMPT_LIMIT_EXHAUSTED' }),
    'No answer (attempts used up)',
  );
  assert.equal(contactLastResult({ isDnc: true }), 'On the do-not-call list');
  assert.equal(contactLastResult({ systemDisposition: 'MACHINE' }), 'Answering machine');
  assert.equal(
    contactLastResult({ systemDisposition: 'MACHINE', isVoicemail: true }),
    'Answering machine, message left',
  );
  assert.equal(
    contactLastResult({ systemDisposition: 'NORMAL_TEMPORARY_FAILURE' }),
    'Carrier refused the call',
  );
  assert.equal(
    contactLastResult({ systemDisposition: 'ANSWERED', requestStatus: 'CALLBACK_SCHEDULED' }),
    'Connected, callback booked',
  );
});

test('a contact nobody has rung says so, and one rung with no report says that instead', () => {
  assert.equal(contactLastResult({ requestStatus: 'SCHEDULED' }), 'Not called yet');
  assert.equal(
    contactLastResult({ requestStatus: 'SCHEDULED', totalCallAttempts: 2 }),
    'Dialled, nothing reported back',
  );
});

test('attempts read as a fraction of the cap, or bare when there is none', () => {
  assert.equal(attemptsText(2, 3), '2 / 3');
  assert.equal(attemptsText(0, 3), '0 / 3');
  assert.equal(attemptsText(4, 0), '4');
  assert.equal(attemptsText(undefined, undefined), '0');
});

test('every filter chip has a served key and a count that comes with the page', () => {
  const states = {
    totalCall: 10,
    DialedCall: 6,
    PendingCall: 3,
    connected: 4,
    DialedButNotAnswered: 2,
    dnc: 1,
  };
  assert.deepEqual(
    CONTACT_FILTERS.map((filter) => [filter.id, contactFilterCount(filter.id, states)]),
    [
      ['all', 10],
      ['pending', 3],
      ['contacted', 4],
      ['tried', 2],
      ['dnc', 1],
    ],
  );
  /* "All" is the only chip with no server filter; the rest name one. */
  assert.deepEqual(
    CONTACT_FILTERS.filter((filter) => !filter.serverKey).map((filter) => filter.id),
    ['all'],
  );
});

test('with no counts yet the chips show nothing rather than a zero they did not measure', () => {
  assert.equal(contactFilterCount('all', null), null);
  assert.equal(contactFilterCount('nonsense', { totalCall: 4 }), null);
});

test('the zone is read off the number and only when the country has one', () => {
  assert.deepEqual(leadLocalZone('+919876543210'), { iso2: 'IN', zone: 'Asia/Kolkata' });
  assert.deepEqual(leadLocalZone('+442079460958'), { iso2: 'GB', zone: 'Europe/London' });
  /* The United States spans many; the table names the one most people keep
     rather than the first one alphabetically (which is the Aleutians). */
  assert.equal(leadLocalZone('+12135103420').zone, 'America/New_York');
  assert.deepEqual(leadLocalZone('12135103420'), { iso2: 'US', zone: 'America/New_York' });
});

test('an unreadable number claims no country and no zone', () => {
  assert.deepEqual(leadLocalZone('1234'), { iso2: '', zone: '' });
  assert.deepEqual(leadLocalZone(''), { iso2: '', zone: '' });
  assert.deepEqual(leadLocalZone(null), { iso2: '', zone: '' });
});

test('a one-word name is a first name, and the rest of a long name is the surname', () => {
  assert.deepEqual(splitContactName('Ada'), ['Ada', '']);
  assert.deepEqual(splitContactName('Ada Lovelace'), ['Ada', 'Lovelace']);
  assert.deepEqual(splitContactName('  Ada  King Lovelace '), ['Ada', 'King Lovelace']);
  assert.deepEqual(splitContactName(''), ['', '']);
});

test('the export row carries what is on screen, in the same words', () => {
  assert.deepEqual(
    contactCsvRow(
      {
        contactName: 'Ada Lovelace',
        contactNumber: '+919876543210',
        contactEmail: 'ada@example.com',
        requestStatus: 'ATTEMPT_LIMIT_EXHAUSTED',
        systemDisposition: 'NO_ANSWER',
        totalCallAttempts: 3,
        billSec: 0,
        callEndTime: '2026-09-13T10:00:00.000Z',
        disposition: { disposition: 'Not interested' },
      },
      3,
    ),
    [
      'Ada',
      'Lovelace',
      '+919876543210',
      'ada@example.com',
      'Asia/Kolkata',
      'Attempts used up',
      '3 / 3',
      'No answer (attempts used up)',
      'Not interested',
      0,
      '2026-09-13T10:00:00.000Z',
    ],
  );
});

/* ── a held contact says why and until when ─────────────────────────── */

test('contactHold: a lead the legal window pushed to later carries its sentence and the due time', () => {
  const now = new Date('2026-09-13T16:00:00.000Z');
  const hold = contactHold(
    { requestStatus: 'SCHEDULED', startExecutionDate: '2026-09-15T03:30:00.000Z', dialerHeldReason: 'It is 9:30 pm for this number; calls resume at 9 am there.' },
    now,
  );
  assert.deepEqual(hold, { reason: 'It is 9:30 pm for this number; calls resume at 9 am there.', until: new Date('2026-09-15T03:30:00.000Z') });
});

test('contactHold: once the due time has passed the old reason is history', () => {
  const now = new Date('2026-09-13T16:00:00.000Z');
  assert.equal(contactHold({ requestStatus: 'SCHEDULED', startExecutionDate: '2026-09-13T15:00:00.000Z', dialerHeldReason: 'stale' }, now), null);
});

test('contactHold: a callback booked for later is a hold with its own words; a due-now lead is not held', () => {
  const now = new Date('2026-09-13T16:00:00.000Z');
  assert.deepEqual(contactHold({ requestStatus: 'CALLBACK_SCHEDULED', startExecutionDate: '2026-09-14T09:00:00.000Z' }, now), {
    reason: 'Callback booked',
    until: new Date('2026-09-14T09:00:00.000Z'),
  });
  assert.equal(contactHold({ requestStatus: 'SCHEDULED', startExecutionDate: null }, now), null);
});

test('contactHold: finished, in-progress and do-not-call leads are never "held"', () => {
  const now = new Date('2026-09-13T16:00:00.000Z');
  assert.equal(contactHold({ requestStatus: 'COMPLETED', startExecutionDate: '2026-09-20T00:00:00.000Z', dialerHeldReason: 'x' }, now), null);
  assert.equal(contactHold({ requestStatus: 'IN_PROCESS', startExecutionDate: '2026-09-20T00:00:00.000Z' }, now), null);
  assert.equal(contactHold({ requestStatus: 'SCHEDULED', isDnc: true, startExecutionDate: '2026-09-20T00:00:00.000Z', dialerHeldReason: 'x' }, now), null);
  assert.equal(contactHold(null, now), null);
});
