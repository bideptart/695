import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RING_CLAIM_SETTLE_MS, decideRingClaim, ringIsElsewhere } from './ring-claim';

const OTHER = 'sip:8lmey7war5@8lmey7war5.invalid;transport=ws';
const MINE = 'sip:d73juew0zq@d73juew0zq.invalid;transport=ws';

const ready = (over: Partial<Parameters<typeof decideRingClaim>[0]> = {}) => ({
  ownsRing: true,
  ownedForMs: RING_CLAIM_SETTLE_MS,
  ringRecord: { campaignId: 'c1', contact: OTHER },
  sipContact: MINE,
  isRegistered: true,
  hasLiveCall: false,
  ...over,
});

test('the elected, registered, idle window claims a ring that points at another window', () => {
  assert.deepEqual(decideRingClaim(ready()), { claim: true, campaignId: 'c1' });
});

test('nothing is claimed when no campaign is joined in this browser', () => {
  const d = decideRingClaim(ready({ ringRecord: { campaignId: '', contact: '' } }));
  assert.equal(d.claim, false);
});

test('a window that is not the elected owner never moves the ring', () => {
  assert.equal(decideRingClaim(ready({ ownsRing: false })).claim, false);
});

test('a window that only just became the owner waits, so a flicker of focus moves nothing', () => {
  assert.equal(decideRingClaim(ready({ ownedForMs: RING_CLAIM_SETTLE_MS - 1 })).claim, false);
  assert.equal(decideRingClaim(ready({ ownedForMs: RING_CLAIM_SETTLE_MS })).claim, true);
});

test('an unregistered window cannot take a ring it could not answer', () => {
  assert.equal(decideRingClaim(ready({ isRegistered: false })).claim, false);
  assert.equal(decideRingClaim(ready({ sipContact: '' })).claim, false);
});

test('a window with a call up leaves the ring where it is', () => {
  assert.equal(decideRingClaim(ready({ hasLiveCall: true })).claim, false);
});

test('a ring that already points here is left alone, however the contact is spelled', () => {
  assert.equal(decideRingClaim(ready({ ringRecord: { campaignId: 'c1', contact: MINE } })).claim, false);
  assert.equal(
    decideRingClaim(ready({ ringRecord: { campaignId: 'c1', contact: MINE.toUpperCase() } })).claim,
    false,
  );
});

test('a record with a campaign but no contact yet is claimed (the join never recorded a contact)', () => {
  assert.deepEqual(decideRingClaim(ready({ ringRecord: { campaignId: 'c1', contact: '' } })), {
    claim: true,
    campaignId: 'c1',
  });
});

test('ringIsElsewhere says so only when a joined campaign rings a different contact', () => {
  assert.equal(ringIsElsewhere({ campaignId: 'c1', contact: OTHER }, MINE), true);
  assert.equal(ringIsElsewhere({ campaignId: 'c1', contact: MINE }, MINE), false);
  assert.equal(ringIsElsewhere({ campaignId: '', contact: OTHER }, MINE), false);
  assert.equal(ringIsElsewhere({ campaignId: 'c1', contact: '' }, MINE), false);
  assert.equal(ringIsElsewhere({ campaignId: 'c1', contact: OTHER }, ''), false);
});
