import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appliesHoldAgent,
  appliesLeadOrder,
  appliesPacingMode,
  holdAgentHelp,
  holdAgentOf,
  leadOrderOf,
  pacingFeatures,
  pacingModeOf,
  pacingV2Fields,
  pacingV2Summary,
} from '@/lib/campaign-pacing-v2';

test('which modes each setting is shown for', () => {
  assert.deepEqual(['PREVIEW', 'PROGRESSIVE', 'PREDICTIVE', 'INBOUND'].map(appliesLeadOrder), [true, true, true, false]);
  assert.deepEqual(['PREVIEW', 'PROGRESSIVE', 'PREDICTIVE', 'INBOUND'].map(appliesHoldAgent), [false, true, true, false]);
  assert.deepEqual(['PREVIEW', 'PROGRESSIVE', 'PREDICTIVE', 'INBOUND'].map(appliesPacingMode), [false, false, true, false]);
});

test('an existing campaign with none of the fields reads as today: oldest due, adaptive, hold on Progressive only', () => {
  assert.equal(leadOrderOf({}), 'oldest_due');
  assert.equal(leadOrderOf(undefined), 'oldest_due');
  assert.equal(leadOrderOf({ lead_order: 'highest_priority' }), 'oldest_due');
  assert.equal(pacingModeOf({}), 'adaptive');
  assert.equal(holdAgentOf('PROGRESSIVE', {}), true);
  assert.equal(holdAgentOf('PREDICTIVE', {}), false);
  assert.equal(holdAgentOf('PREVIEW', { reserve_agent_before_dial: true }), false);
});

test('the hold switch reads values the way campaign-api does', () => {
  assert.equal(holdAgentOf('PROGRESSIVE', { reserve_agent_before_dial: false }), false);
  assert.equal(holdAgentOf('PREDICTIVE', { reserve_agent_before_dial: true }), true);
  assert.equal(holdAgentOf('PREDICTIVE', { reserve_agent_before_dial: 'on' }), true);
  assert.equal(holdAgentOf('PROGRESSIVE', { reserve_agent_before_dial: 'no' }), false);
  assert.equal(holdAgentOf('PROGRESSIVE', { reserve_agent_before_dial: '' }), true);
});

test('the save carries only keys the form holds - none for a campaign that never set them', () => {
  assert.deepEqual(pacingV2Fields({ max_lines: 4 }), {});
  assert.deepEqual(pacingV2Fields(undefined), {});
  assert.deepEqual(pacingV2Fields({ lead_order: '', pacing_mode: null, reserve_agent_before_dial: undefined }), {});
  assert.deepEqual(pacingV2Fields({ lead_order: 'newest', pacing_mode: 'fixed', reserve_agent_before_dial: false }), {
    lead_order: 'newest',
    pacing_mode: 'fixed',
    reserve_agent_before_dial: false,
  });
  // a value saved by something newer than this screen goes back untouched
  assert.deepEqual(pacingV2Fields({ lead_order: 'highest_priority' }), { lead_order: 'highest_priority' });
  assert.deepEqual(pacingV2Fields({ reserve_agent_before_dial: 'true' }), { reserve_agent_before_dial: true });
});

test('server features: nothing is offered until the server says so', () => {
  assert.equal(pacingFeatures(null).ready, false);
  assert.equal(pacingFeatures({ abandonCapPercent: 3 }).ready, false);
  assert.equal(pacingFeatures({ dialerFeatures: { pacingV2: 'yes' } }).ready, false);
  const ok = pacingFeatures({
    dialerFeatures: { pacingV2: true, leadOrders: ['oldest_due', 'newest', 'fewest_attempts'], pacingModes: ['adaptive', 'fixed'], holdAgent: true },
  });
  assert.equal(ok.ready, true);
  assert.deepEqual(ok.leadOrders, ['oldest_due', 'newest', 'fewest_attempts']);
  assert.equal(ok.holdAgent, true);
});

test('help text follows the mode and the switch', () => {
  assert.match(holdAgentHelp('PROGRESSIVE', true), /the call is not placed/);
  assert.match(holdAgentHelp('PROGRESSIVE', false), /^No agent is held/);
  assert.match(holdAgentHelp('PREDICTIVE', true), /dialling ahead carries on/);
  assert.equal(holdAgentHelp('PREDICTIVE', false), 'No agent is held before a call; whoever is free when the customer answers takes it.');
});

test('review lines per mode', () => {
  assert.deepEqual(pacingV2Summary('INBOUND', {}, true), []);
  assert.deepEqual(pacingV2Summary('PREVIEW', {}, true), ['Lead order: oldest due first.']);
  const progressive = pacingV2Summary('PROGRESSIVE', { reserve_agent_before_dial: false }, true);
  assert.deepEqual(progressive, ['Lead order: oldest due first.', 'No agent is held before a call.']);
  const predictive = pacingV2Summary('PREDICTIVE', { lead_order: 'newest', pacing_mode: 'fixed' }, true);
  assert.equal(predictive[0], 'Lead order: newest lead first.');
  assert.match(predictive[1], /^Fixed ratio/);
  assert.equal(predictive[2], 'No agent is held before a call.');
  assert.match(pacingV2Summary('PREDICTIVE', {}, false).at(-1) || '', /server update/);
});
