import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignRecordingByPolicy } from './recording-policy';

/* The company rule on tenant dce7d7ea on 3 Nov 2026, as fs-xml-api resolved it
   for the "QA Preview" lead call: source company, locked by company, mode all. */
const LOCKED_ALL = { apply: true, locked: true, automatic: { enabled: true, value: 'all' } };
const UNLOCKED_ALL = { apply: true, locked: false, automatic: { enabled: true, value: 'all' } };
const OFF = { apply: true, locked: true, automatic: { enabled: false, value: 'all' } };

test('a locked company "record all calls" rule records a Preview campaign whatever its switch says', () => {
  const policy = campaignRecordingByPolicy(LOCKED_ALL, 'preview');
  assert.equal(policy.forced, true);
  assert.equal(policy.label, "Recorded by your company's policy");
  assert.match(policy.detail, /Company settings › Recording, locked/);
});

test('an unlocked company rule only may record a Preview call (people can choose)', () => {
  const policy = campaignRecordingByPolicy(UNLOCKED_ALL, 'preview');
  assert.equal(policy.forced, false);
  assert.equal(policy.mayRecord, true);
});

test('server-dialled and inbound campaigns follow the company on/off, lock or not', () => {
  assert.equal(campaignRecordingByPolicy(UNLOCKED_ALL, 'server_dialled').forced, true);
  assert.equal(campaignRecordingByPolicy(UNLOCKED_ALL, 'inbound').forced, true);
});

test('company recording off, missing or the wrong direction says nothing', () => {
  for (const kind of ['preview', 'server_dialled', 'inbound'] as const) {
    assert.equal(campaignRecordingByPolicy(OFF, kind).label, '');
    assert.equal(campaignRecordingByPolicy(undefined, kind).label, '');
    assert.equal(campaignRecordingByPolicy('not json', kind).label, '');
  }
  const incomingOnly = { apply: true, locked: true, automatic: { enabled: true, value: 'incoming' } };
  assert.equal(campaignRecordingByPolicy(incomingOnly, 'preview').forced, false);
  assert.equal(campaignRecordingByPolicy(incomingOnly, 'inbound').forced, true);
});
