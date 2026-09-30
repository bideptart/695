import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WRAPUP_NOTE_MAX_LENGTH, buildWrapupNotePayload, headerValue } from './wrapup-note';

const user = {
  uuid: 'user-1',
  user_info: { first_name: 'Sushil', last_name: 'K', extension: '1000' },
};

const campaignSession = {
  id: 'sess-1',
  remoteNumber: '+919824540215',
  remoteName: 'Owner test 3',
  campaignMetaData: { id: 'camp-1', response: { name: 'Owner progressive', dialMethod: 'PROGRESSIVE' } },
  liveCallData: {
    sip_call_id: 'sip-abc',
    contact_uuid: 'contact-9',
    campaign_number_uuid: 'cn-9',
    contact_name: 'Owner test 3',
  },
  headers: {},
};

const queueSession = {
  id: 'sess-2',
  remoteNumber: '+12135103420',
  queueMetaData: { id: 'queue-1', response: { name: 'Support' } },
  liveCallData: { sip_call_id: 'sip-def' },
  headers: {},
};

const NOW = new Date('2026-09-13T10:00:00.000Z');

test('headers are read case-insensitively', () => {
  assert.equal(headerValue({ 'X-CID': ['abc'] }, 'x-cid'), 'abc');
  assert.equal(headerValue({ 'x-cid': [] }, 'x-cid'), '');
  assert.equal(headerValue(undefined, 'x-cid'), '');
});

test('a campaign call saves the note against the same lead and call', () => {
  const payload = buildWrapupNotePayload({
    session: campaignSession,
    user,
    text: '  Asked for a call back on Friday.  ',
    now: NOW,
  });
  assert.ok(payload);
  assert.equal(payload.source, 'LEAD');
  assert.equal(payload.note.note, 'Asked for a call back on Friday.');
  assert.equal(payload.note.name, 'Sushil K');
  assert.equal(payload.note.extension, '1000');
  assert.equal(payload.note.createdAt, NOW.toISOString());
  assert.equal(payload.sipCallId, 'sip-abc');
  assert.equal(payload.contactId, 'contact-9');
  assert.equal(payload.campaignNumberId, 'cn-9');
  assert.equal(payload.queueUuid, null);
  assert.deepEqual(payload.serviceDetail, {
    name: 'Owner progressive',
    type: 'PROGRESSIVE',
    uuid: 'camp-1',
  });
});

test('a queue call saves against the queue instead', () => {
  const payload = buildWrapupNotePayload({ session: queueSession, user, text: 'Resolved.', now: NOW });
  assert.ok(payload);
  assert.equal(payload.source, 'QUEUE');
  assert.equal(payload.queueUuid, 'queue-1');
  assert.equal(payload.campaignNumberId, null);
  assert.equal(payload.serviceDetail.type, 'QUEUE');
});

test('a call that is both, flagged CAMPAIGN by the switch, is saved as a lead', () => {
  const payload = buildWrapupNotePayload({
    session: {
      ...campaignSession,
      queueMetaData: { id: 'queue-1', response: { name: 'Campaign queue' } },
      headers: { 'X-ForwardType': ['CAMPAIGN'] },
    },
    user,
    text: 'note',
    now: NOW,
  });
  assert.ok(payload);
  assert.equal(payload.source, 'LEAD');
  assert.equal(payload.queueUuid, null);
});

test('nothing typed saves nothing', () => {
  assert.equal(buildWrapupNotePayload({ session: campaignSession, user, text: '   ' }), null);
  assert.equal(buildWrapupNotePayload({ session: campaignSession, user, text: null }), null);
});

test('a plain outside call has nowhere to save a note, so none is built', () => {
  const payload = buildWrapupNotePayload({
    session: { id: 'sess-3', remoteNumber: '+15550001111', headers: {} },
    user,
    text: 'hello',
  });
  assert.equal(payload, null);
});

test('a call with no id at all is refused rather than posted blind', () => {
  const payload = buildWrapupNotePayload({
    session: { ...campaignSession, id: '', liveCallData: { contact_uuid: 'c' }, headers: {} },
    user,
    text: 'hello',
  });
  assert.equal(payload, null);
});

test('the sip call id falls back to the headers and then to the session', () => {
  const fromHeader = buildWrapupNotePayload({
    session: { ...campaignSession, liveCallData: null, headers: { 'X-CID': ['header-cid'] } },
    user,
    text: 'x',
  });
  assert.equal(fromHeader?.sipCallId, 'header-cid');

  const fromSession = buildWrapupNotePayload({
    session: { ...campaignSession, liveCallData: null, headers: {} },
    user,
    text: 'x',
  });
  assert.equal(fromSession?.sipCallId, 'sess-1');
});

test('a very long note is capped rather than refused', () => {
  const payload = buildWrapupNotePayload({
    session: campaignSession,
    user,
    text: 'a'.repeat(WRAPUP_NOTE_MAX_LENGTH + 500),
  });
  assert.equal(payload?.note.note.length, WRAPUP_NOTE_MAX_LENGTH);
});
