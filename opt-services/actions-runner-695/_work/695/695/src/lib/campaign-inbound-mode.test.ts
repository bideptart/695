import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  campaignModeSetting,
  effectiveMode,
  flagStateOfError,
  lockedModeOf,
  protectedFlagSentence,
  readModeMemory,
  rememberMode,
  sessionWriteFor,
} from './campaign-inbound-mode';

test('an unknown or missing setting means the agent chooses', () => {
  assert.equal(campaignModeSetting({}), 'agent_choice');
  assert.equal(campaignModeSetting(null), 'agent_choice');
  assert.equal(campaignModeSetting({ settings: { inbound_session_mode: 'weird' } }), 'agent_choice');
  assert.equal(campaignModeSetting({ settings: { inbound_session_mode: ' Protected ' } }), 'protected');
  assert.equal(lockedModeOf({ settings: { inbound_session_mode: 'agent_choice' } }), null);
  assert.equal(lockedModeOf({ settings: { inbound_session_mode: 'blended' } }), 'blended');
});

test('the admin lock wins over anything the agent chose', () => {
  const memory = rememberMode({}, 'c1', 'blended');
  assert.equal(effectiveMode({ _id: 'c1', settings: { inbound_session_mode: 'protected' } }, memory), 'protected');
});

test('the per-campaign choice, then the latest choice, then Blended', () => {
  let memory = rememberMode({}, 'c1', 'protected');
  memory = rememberMode(memory, 'c2', 'blended');
  assert.equal(effectiveMode({ _id: 'c1' }, memory), 'protected');
  assert.equal(effectiveMode({ _id: 'c3' }, memory), 'blended');
  assert.equal(effectiveMode({ _id: 'c3' }, rememberMode({}, 'c9', 'protected')), 'protected');
  assert.equal(effectiveMode({ _id: 'c3' }, {}), 'blended');
});

test('memory survives a round trip and drops junk', () => {
  const memory = rememberMode({}, 'c1', 'protected');
  assert.deepEqual(readModeMemory(JSON.stringify(memory)), memory);
  assert.deepEqual(readModeMemory('not json'), {});
  assert.deepEqual(readModeMemory(JSON.stringify({ last: 'x', byCampaign: { a: 'protected', b: 'nope' } })), {
    byCampaign: { a: 'protected' },
  });
});

test('memory is bounded', () => {
  let memory = {};
  for (let i = 0; i < 80; i += 1) memory = rememberMode(memory, `c${i}`, 'blended');
  assert.equal(Object.keys((memory as any).byCampaign).length, 50);
  assert.equal((memory as any).byCampaign.c79, 'blended');
});

test('joining Protected sets the flag once', () => {
  const first = sessionWriteFor({ joinedCampaignId: 'c1', mode: 'protected', previous: null });
  assert.deepEqual(first, { mode: 'protected', campaignId: 'c1' });
  assert.equal(sessionWriteFor({ joinedCampaignId: 'c1', mode: 'protected', previous: first }), null);
});

test('switching campaign while Protected moves the flag', () => {
  assert.deepEqual(
    sessionWriteFor({ joinedCampaignId: 'c2', mode: 'protected', previous: { mode: 'protected', campaignId: 'c1' } }),
    { mode: 'protected', campaignId: 'c2' },
  );
});

test('Blended lifts an earlier Protected, and sends nothing otherwise', () => {
  assert.deepEqual(
    sessionWriteFor({ joinedCampaignId: 'c1', mode: 'blended', previous: { mode: 'protected', campaignId: 'c1' } }),
    { mode: 'off', campaignId: 'c1' },
  );
  assert.equal(sessionWriteFor({ joinedCampaignId: 'c1', mode: 'blended', previous: null }), null);
});

test('leaving lifts only what this tab set', () => {
  assert.deepEqual(
    sessionWriteFor({ joinedCampaignId: null, mode: 'protected', previous: { mode: 'protected', campaignId: 'c1' } }),
    { mode: 'off', campaignId: 'c1' },
  );
  /* A tab that never joined must not clear another window's session. */
  assert.equal(sessionWriteFor({ joinedCampaignId: null, mode: 'protected', previous: null }), null);
});

test('a missing endpoint reads as not installed, not as a failure', () => {
  assert.equal(flagStateOfError(404), 'not_installed');
  assert.equal(flagStateOfError(500), 'failed');
  assert.equal(flagStateOfError(undefined), 'failed');
  assert.match(String(protectedFlagSentence('not_installed')), /still ring/);
  assert.equal(protectedFlagSentence('on'), null);
});
