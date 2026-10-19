import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadSummary } from './lead-campaign-summary';

test('nobody on a campaign reads as empty', () => {
  assert.equal(leadSummary(undefined).category, null);
  assert.equal(leadSummary([]).campaigns, 0);
});

test('a booked callback outranks everything, and the rest are counted', () => {
  const sum = leadSummary([
    { campaignName: 'A', attemptsMade: 3, maxAttempts: 3, attemptsLeft: 0 },
    { campaignName: 'B', requestStatus: 'CALLBACK_SCHEDULED', attemptsMade: 1, maxAttempts: 3, attemptsLeft: 2, lastOutcome: 'Interested', owner: { name: 'Kamran' } },
  ]);
  assert.equal(sum.category, 'callback');
  assert.equal(sum.attempts, '1 of 3 · +1 campaign');
  assert.equal(sum.lastOutcome, 'Interested');
  assert.equal(sum.owner, 'Kamran');
  assert.equal(sum.campaignNames, 'A\nB');
});

test('used up and outside hours are told apart', () => {
  assert.equal(leadSummary([{ attemptsLeft: 0, attemptsMade: 3, maxAttempts: 3 }]).category, 'used');
  assert.equal(leadSummary([{ attemptsLeft: 2, heldReason: 'Outside its calling hours until 09:00' }]).category, 'hours');
  assert.equal(leadSummary([{ attemptsLeft: 2 }]).category, 'callable');
});
