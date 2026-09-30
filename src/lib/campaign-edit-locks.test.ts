import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areLeadsLocked, leadEditLock } from './campaign-edit-locks';

test('a campaign that has not started lets its leads be changed', () => {
  assert.equal(leadEditLock('NEW').locked, false);
  assert.equal(leadEditLock('').locked, false);
  assert.equal(leadEditLock(undefined).locked, false);
});

/* The defect: the owner paused a campaign to fix it and could not touch the
   lead list at all. */
test('a paused campaign lets its leads be changed', () => {
  assert.equal(leadEditLock('PAUSE').locked, false);
  assert.equal(leadEditLock('PAUSED').locked, false);
  assert.equal(leadEditLock('RESCHEDULED').locked, false);
});

test('a running campaign is locked, and says to pause it', () => {
  const lock = leadEditLock('PROCESSING');
  assert.equal(lock.locked, true);
  assert.match(lock.reason, /Pause it/);
});

test('a finished campaign is locked, and says it keeps its list', () => {
  const lock = leadEditLock('COMPLETED');
  assert.equal(lock.locked, true);
  assert.match(lock.reason, /finished/);
});

test('a locked campaign always has a reason to show', () => {
  for (const status of ['PROCESSING', 'COMPLETED', 'processing', ' completed ']) {
    const lock = leadEditLock(status);
    assert.equal(lock.locked, true);
    assert.ok(lock.reason.length > 20, `no sentence for ${status}`);
  }
});

test('an open campaign carries no sentence', () => {
  assert.equal(leadEditLock('PAUSE').reason, '');
});

test('the boolean form agrees with the rule', () => {
  assert.equal(areLeadsLocked('PROCESSING'), true);
  assert.equal(areLeadsLocked('PAUSE'), false);
});

/* An inbound campaign is created already running and has no lead list at all.
   The old rule locked the number customers call from the moment it existed. */
test('an inbound campaign is never locked', () => {
  assert.equal(leadEditLock('PROCESSING', 'INBOUND').locked, false);
  assert.equal(leadEditLock('COMPLETED', 'INBOUND').locked, false);
  assert.equal(areLeadsLocked('PROCESSING', 'INBOUND'), false);
});

test('every other mode still follows the status', () => {
  assert.equal(leadEditLock('PROCESSING', 'PREDICTIVE').locked, true);
  assert.equal(leadEditLock('PAUSE', 'PREDICTIVE').locked, false);
});
