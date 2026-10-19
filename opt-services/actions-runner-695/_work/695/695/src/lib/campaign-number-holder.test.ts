import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberHolder } from './campaign-number-holder';

const row = (rule: any) => ({ did_number: '+16592427181', forward_call_actions: JSON.stringify({ call_handling: { business_hours: rule } }) });
const campaigns = [
  { _id: 'c2', name: 'Test Inbound 2', queue: '2715@x.com', campaignStatus: 'PROCESSING' },
  { _id: 'c1', name: 'Test Inbound', queue: '5624@x.com', campaignStatus: 'PAUSE' },
];

test('a number nobody campaign-routed is free', () => {
  assert.equal(numberHolder(row({ type: 'EXTENSION', value: '1000' }), campaigns), null);
  assert.equal(numberHolder({}, campaigns), null);
});

test('the running campaign holding a number is named', () => {
  const held = numberHolder(row({ type: 'QUEUE', value: 'q2', extension: '2715', name: 'Test Inbound 2', campaign_routed: true }), campaigns);
  assert.deepEqual(held, { name: 'Test Inbound 2', queueUuid: 'q2', campaignId: 'c2', running: true });
});

test('the campaign being edited does not hold its own number against itself', () => {
  const rule = { type: 'QUEUE', value: 'q2', extension: '2715', name: 'Test Inbound 2', campaign_routed: true };
  assert.equal(numberHolder(row(rule), campaigns, { campaignId: 'c2' }), null);
  assert.equal(numberHolder(row(rule), campaigns, { queueUuid: 'q2' }), null);
});

test('a paused holder is reported as not running', () => {
  const held = numberHolder(row({ type: 'QUEUE', value: 'q1', extension: '5624', name: 'Test Inbound', campaign_routed: true }), campaigns);
  assert.equal(held?.running, false);
});
