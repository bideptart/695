import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offerEndNotice, unansweredOfferEnds, type OfferSeen } from './inbound-offer-log';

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
