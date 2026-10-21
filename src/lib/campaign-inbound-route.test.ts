import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findDidRowFor,
  inboundNumberOf,
  inboundRouteOf,
  inboundStartBlock,
  ruleSendsToCampaign,
  ruleSendsToQueue,
} from './campaign-inbound-route';

const did = (rule: any, number = '16592427181') => ({
  uuid: 'did-1',
  did_number: number,
  forward_call_actions: JSON.stringify({ call_handling: { business_hours: rule } }),
});
const ME = {
  _id: 'c2',
  name: 'Test Inbound 2',
  dialMethod: 'INBOUND',
  campaignStatus: 'PAUSE',
  queue_uuid: 'q2',
  queue: '2715@x.com',
  callerId: ['+16592427181'],
};
const OTHER_RUNNING = { _id: 'c1', name: 'Test Inbound', dialMethod: 'INBOUND', campaignStatus: 'PROCESSING', queue_uuid: 'q1', queue: '5624@x.com' };
const OTHER_PAUSED = { ...OTHER_RUNNING, campaignStatus: 'PAUSE' };
const ownRule = { type: 'EXTENSION', value: '1000' };
const toMe = { type: 'QUEUE', value: 'q2', extension: '2715', name: 'Test Inbound 2', campaign_routed: true };
const toOther = { type: 'QUEUE', value: 'q1', extension: '5624', name: 'Test Inbound', campaign_routed: true };

const of = (o: any) => inboundRouteOf({ inventoryKnown: true, campaigns: [ME, OTHER_RUNNING], ...o });

test('a campaign that is not inbound is not judged', () => {
  const r = of({ campaign: { ...ME, dialMethod: 'PREVIEW' }, inventory: [] });
  assert.equal(r.state, 'not_inbound');
  assert.equal(r.blocksStart, false);
  assert.equal(inboundStartBlock(r), '');
});

test('routed: the number rule points at this campaign queue', () => {
  const r = of({ campaign: ME, inventory: [did(toMe)] });
  assert.equal(r.state, 'routed');
  assert.equal(r.receives, true);
  assert.equal(r.blocksStart, false);
  assert.equal(r.number, '+16592427181');
});

test('the number rule in force (the owner case): Start refused, one-click fix offered', () => {
  const r = of({ campaign: ME, inventory: [did(ownRule)] });
  assert.equal(r.state, 'own_rule');
  assert.equal(r.receives, false);
  assert.equal(r.blocksStart, true);
  assert.equal(r.canFix, true);
  assert.match(inboundStartBlock(r), /follow the number's own rule/);
  assert.match(r.short, /own rule/);
  assert.equal(r.where, "Calls to +16592427181 follow the number's own rule, not this campaign.");
});

test('held by another running campaign: refused, no one-click steal', () => {
  const r = of({ campaign: ME, inventory: [did(toOther)] });
  assert.equal(r.state, 'held_by_running');
  assert.equal(r.holderName, 'Test Inbound');
  assert.equal(r.blocksStart, true);
  assert.equal(r.canFix, false);
  assert.match(r.reason, /Pause Test Inbound/);
});

test('held by a campaign that is not running: refused, fix offered', () => {
  const r = of({ campaign: ME, inventory: [did(toOther)], campaigns: [ME, OTHER_PAUSED] });
  assert.equal(r.state, 'held_by_other');
  assert.equal(r.canFix, true);
  assert.equal(r.blocksStart, true);
});

test('no number: refused, nothing to route', () => {
  const r = of({ campaign: { ...ME, callerId: [], settings: {} }, inventory: [did(toMe)] });
  assert.equal(r.state, 'no_number');
  assert.equal(r.blocksStart, true);
  assert.equal(r.canFix, false);
});

test('inventory unreadable: never blocks, says it could not check', () => {
  const r = inboundRouteOf({ campaign: ME, inventory: [], inventoryKnown: false, campaigns: [] });
  assert.equal(r.state, 'unknown');
  assert.equal(r.receives, null);
  assert.equal(r.blocksStart, false);
  assert.match(r.reason, /Couldn't check the number/);
});

test('number missing from a cut-short list is unknown; from a full list it blocks', () => {
  assert.equal(of({ campaign: ME, inventory: [did(toMe, '15550000000')], inventoryComplete: false }).state, 'unknown');
  const full = of({ campaign: ME, inventory: [did(toMe, '15550000000')] });
  assert.equal(full.state, 'not_in_inventory');
  assert.equal(full.blocksStart, true);
});

test('a list row with only the queue extension is matched on it', () => {
  const row = { ...ME, queue_uuid: undefined };
  assert.equal(of({ campaign: row, inventory: [did(toMe)] }).state, 'routed');
  assert.equal(ruleSendsToCampaign(did(toMe), row), true);
  assert.equal(ruleSendsToCampaign(did(toOther), row), false);
});

test('no queue at all blocks without a fix', () => {
  const r = of({ campaign: { ...ME, queue_uuid: '', queue: '' }, inventory: [did(ownRule)] });
  assert.equal(r.state, 'no_queue');
  assert.equal(r.canFix, false);
});

test('a change just made wins over a list that has not caught up', () => {
  assert.equal(of({ campaign: ME, inventory: [did(ownRule)], routedOverride: true }).state, 'routed');
  assert.equal(of({ campaign: ME, inventory: [did(toMe)], routedOverride: false }).state, 'own_rule');
});

test('helpers: number, row and queue rule', () => {
  assert.equal(inboundNumberOf({ settings: { inbound: { did_number: '+1 659 242 7181' } }, callerId: ['x'] }), '+1 659 242 7181');
  assert.equal(findDidRowFor([did(toMe)], '+1 (659) 242-7181')?.uuid, 'did-1');
  assert.equal(findDidRowFor([did(toMe)], ''), null);
  assert.equal(ruleSendsToQueue(did(toMe), 'q2'), true);
  assert.equal(ruleSendsToQueue(did({ ...toMe, type: 'queue' }), 'q2'), true);
  assert.equal(ruleSendsToQueue(did(toMe), ''), false);
  assert.equal(ruleSendsToQueue({ forward_call_actions: 'not json' }, 'q2'), false);
});
