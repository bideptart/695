const assert = require('node:assert/strict');
const { conferenceMatchesSession } = require('./conference-association.build.cjs');
const originalUuid = 'aaaabbbb-1111-4222-8333-ccccddddeeee';
const survivingUuid = '11112222-3333-4444-8555-666677778888';
const otherUuid = '9999aaaa-bbbb-4ccc-8ddd-eeeeffff0000';
const conference = {
  conference_id: `${originalUuid}_${survivingUuid}`,
  sip_call_ids: [],
  conference_members: [
    { uniqueId: originalUuid, number: '+917867869278' },
    { uniqueId: survivingUuid, number: '+917203849278' },
  ],
};
// The original browser SIP leg ended after the merge. Its terminal status
// must not prevent the still-live second leg from receiving the roster.
assert.equal(conferenceMatchesSession(conference, null, ['second-browser-call-id'], [survivingUuid]), true);
assert.equal(conferenceMatchesSession(conference, null, ['unrelated-id'], [otherUuid]), false);
assert.equal(conferenceMatchesSession(
  { ...conference, sip_call_ids: ['FIRST-CALL-ID', 'SECOND-CALL-ID'] },
  null, ['second-call-id'], [],
), true);
assert.equal(conferenceMatchesSession(
  { ...conference, sip_call_ids: ['FIRST-CALL-ID'] },
  { conference_id: conference.conference_id }, [], [],
), true);
assert.equal(conferenceMatchesSession(
  { ...conference, conference_id: `${otherUuid}_${originalUuid}`, sip_call_ids: [], conference_members: [{ uniqueId: otherUuid }] },
  null, ['unrelated-id'], [survivingUuid],
), false);
console.log('conference-association: 5 passed, 0 failed');
