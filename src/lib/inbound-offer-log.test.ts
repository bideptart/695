import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsAsMissed, offerEndNotice, unansweredOfferEnds, watchOffers, type OfferSeen } from './inbound-offer-log';

const seen = (over: Partial<OfferSeen>): OfferSeen => ({
  id: 'a',
  inbound: true,
  ringing: true,
  connected: false,
  over: false,
  ...over,
});

test('an inbound offer that vanished unanswered is counted', () => {
  assert.deepEqual(unansweredOfferEnds([seen({})], []), ['a']);
  assert.deepEqual(unansweredOfferEnds([seen({})], [seen({ ringing: false, over: true })]), ['a']);
});

test('an answered offer is not', () => {
  assert.deepEqual(unansweredOfferEnds([seen({})], [seen({ ringing: false, connected: true })]), []);
  assert.deepEqual(unansweredOfferEnds([seen({})], [seen({ ringing: false, connected: true, over: true })]), []);
});

test('still ringing, outbound, or never offered: nothing', () => {
  assert.deepEqual(unansweredOfferEnds([seen({})], [seen({})]), []);
  assert.deepEqual(unansweredOfferEnds([seen({ inbound: false })], []), []);
  assert.deepEqual(unansweredOfferEnds([seen({ ringing: false })], []), []);
});

test('the notice says where the caller went', () => {
  assert.match(offerEndNotice(true), /^You declined/);
  assert.match(offerEndNotice(false), /^Missed/);
  assert.match(offerEndNotice(false), /queue/);
});

test('a pending offer is watched until it is put through or ends', () => {
  let w = watchOffers([], [seen({})]);
  assert.deepEqual(w, { pending: ['a'], ended: [] });
  /* Accept pressed (200 OK sent) but no ACK yet: still pending. */
  w = watchOffers(w.pending, [seen({ ringing: false })]);
  assert.deepEqual(w, { pending: ['a'], ended: [] });
  /* The switch had cancelled it: gone without being put through. */
  w = watchOffers(w.pending, []);
  assert.deepEqual(w, { pending: [], ended: ['a'] });
});

test('an offer the switch put through is not an end', () => {
  let w = watchOffers([], [seen({})]);
  w = watchOffers(w.pending, [seen({ ringing: false, connected: true })]);
  assert.deepEqual(w, { pending: [], ended: [] });
  assert.deepEqual(watchOffers(w.pending, []), { pending: [], ended: [] });
  /* Not inbound: never watched. */
  assert.deepEqual(watchOffers([], [seen({ inbound: false })]), { pending: [], ended: [] });
});

test('a colleague\'s answer and a caller who hung up are not missed calls', () => {
  assert.equal(countsAsMissed('colleague'), false);
  assert.equal(countsAsMissed('caller-left'), false);
  assert.equal(countsAsMissed('not-reached'), false);
  assert.equal(countsAsMissed('missed'), true);
  assert.equal(countsAsMissed(null), true);
  assert.equal(countsAsMissed('missed', true), false);
});

test('the notice says what happened', () => {
  assert.equal(offerEndNotice(false, 'colleague'), 'Answered by a colleague.');
  assert.equal(offerEndNotice(false, 'colleague', 'hamza user'), 'Answered by hamza user.');
  assert.equal(offerEndNotice(false, 'caller-left'), 'The caller hung up.');
  assert.match(offerEndNotice(false, 'missed'), /^Missed/);
  assert.match(offerEndNotice(false), /^Missed/);
  assert.match(offerEndNotice(true, 'colleague'), /^You declined/);
});
