import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignCopySource, copyName } from './campaign-copy';

test('a copy gets a free name', () => {
  assert.equal(copyName('Renewals'), 'Renewals (copy)');
  assert.equal(copyName('Renewals', ['renewals (copy)']), 'Renewals (copy 2)');
  assert.equal(copyName('Renewals', ['Renewals (copy)', 'Renewals (copy 2)']), 'Renewals (copy 3)');
  assert.equal(copyName(''), 'Untitled campaign (copy)');
});

test('identity, history and dates are dropped; the setup is kept', () => {
  const copy = campaignCopySource({
    _id: 'x', name: 'Renewals', campaignStatus: 'PROCESSING', queue: 'q@d', queue_extension: '2715',
    startDate: '2026-10-01', endDate: '2026-10-31', campaignAnalytics: { a: 1 }, createdAt: 'now',
    dialMethod: 'PROGRESSIVE', members: [{ user_uuid: 'u1' }], groupId: ['g'], dialerSetting: { wrapup_time: 30 },
    settings: { recording: true },
  });
  assert.equal(copy._id, undefined);
  assert.equal(copy.queue, undefined);
  assert.equal(copy.startDate, undefined);
  assert.equal(copy.campaignAnalytics, undefined);
  assert.equal(copy.campaignStatus, 'NEW');
  assert.equal(copy.name, 'Renewals (copy)');
  assert.equal(copy.dialMethod, 'PROGRESSIVE');
  assert.deepEqual(copy.members, [{ user_uuid: 'u1' }]);
  assert.deepEqual(copy.dialerSetting, { wrapup_time: 30 });
  assert.deepEqual(copy.settings, { recording: true });
});

test('an inbound copy never takes over the source number', () => {
  const copy = campaignCopySource({
    name: 'Support', dialMethod: 'INBOUND',
    settings: { inbound: { route_number: true, did_number: '+1659', did_uuid: 'd', previous_business_hours: {} } },
  });
  assert.deepEqual(copy.settings.inbound, { route_number: false });
});

test('a template keeps its own name', () => {
  assert.equal(campaignCopySource({ name: 'Renewal template' }, { kind: 'template' }).name, 'Renewal template');
  assert.equal(campaignCopySource(null), null);
});
