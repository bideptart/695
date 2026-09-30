import test from 'node:test';
import assert from 'node:assert/strict';

import {
  campaignRecordHistory,
  historyActor,
  standingStateEntry,
  wasChangedAfterCreation,
} from './campaign-history';

const CREATED = '2026-09-01T09:00:00.000Z';

test('a campaign saved once shows only its state and its creation', () => {
  const entries = campaignRecordHistory({
    createdAt: CREATED,
    updatedAt: CREATED,
    createdByName: 'Ada Lovelace',
    campaignStatus: 'NEW',
  });
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ['state-new', 'created'],
  );
  assert.equal(entries[1].who, 'Ada Lovelace');
  assert.equal(entries[1].what, 'Created the campaign');
});

test('a later write is a separate entry with its own person', () => {
  const entries = campaignRecordHistory({
    createdAt: CREATED,
    updatedAt: '2026-09-03T11:30:00.000Z',
    createdByName: 'Ada Lovelace',
    updatedByName: 'Grace Hopper',
    campaignStatus: 'PROCESSING',
  });
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ['state-running', 'changed', 'created'],
  );
  assert.equal(entries[1].who, 'Grace Hopper');
});

test('a save within a moment of creation is the same act, not two', () => {
  assert.equal(wasChangedAfterCreation(CREATED, CREATED), false);
  assert.equal(wasChangedAfterCreation(CREATED, '2026-09-01T09:00:01.000Z'), false);
  assert.equal(wasChangedAfterCreation(CREATED, '2026-09-01T09:00:05.000Z'), true);
  assert.equal(wasChangedAfterCreation(null, CREATED), false);
  assert.equal(wasChangedAfterCreation(CREATED, 'not a date'), false);
});

test('the pause carries the time and the sentence the server gave', () => {
  const entry = standingStateEntry(
    { campaignStatus: 'PAUSE', pausedBy: 'SYSTEM', pausedAt: '2026-09-05T08:00:00.000Z' },
    { title: 'Stopped by the system', text: 'The account has no credit.' },
  );
  assert.equal(entry?.what, 'Stopped by the system');
  assert.equal(entry?.detail, 'The account has no credit.');
  assert.equal(entry?.when, '2026-09-05T08:00:00.000Z');
  assert.equal(entry?.tone, 'crit');
});

test('a pause with nothing stored still says something true', () => {
  const entry = standingStateEntry({ campaignStatus: 'PAUSE', pausedBy: 'HOURS' }, null);
  assert.equal(entry?.what, 'Paused');
  assert.equal(entry?.when, '');
  assert.match(entry?.detail || '', /calling window closed/);
  assert.equal(entry?.tone, 'warn');
});

test('a running state never claims a start time it does not have', () => {
  const entry = standingStateEntry({ campaignStatus: 'PROCESSING', updatedAt: CREATED }, null);
  assert.equal(entry?.when, '');
  assert.match(entry?.detail || '', /does not record the moment a campaign was started/);
});

test('an inbound line is receiving calls, not running a dialler', () => {
  const entry = standingStateEntry({ campaignStatus: 'PROCESSING', dialMethod: 'INBOUND' }, null);
  assert.equal(entry?.what, 'Receiving calls');
});

test('a completed campaign says so without inventing a finish time', () => {
  const entry = standingStateEntry({ campaignStatus: 'COMPLETED' }, null);
  assert.equal(entry?.what, 'Completed');
  assert.equal(entry?.when, '');
});

test('an unknown state adds no standing entry at all', () => {
  assert.equal(standingStateEntry({ campaignStatus: 'RESCHEDULED' }, null), null);
  assert.deepEqual(campaignRecordHistory(null), []);
  assert.deepEqual(campaignRecordHistory(undefined), []);
});

test('an action with nobody against it is the system, never a borrowed name', () => {
  assert.equal(historyActor(''), 'The system');
  assert.equal(historyActor(null), 'The system');
  assert.equal(historyActor('  '), 'The system');
  assert.equal(historyActor('Ada Lovelace'), 'Ada Lovelace');
});
