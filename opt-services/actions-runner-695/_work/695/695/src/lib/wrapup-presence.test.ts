import assert from 'node:assert/strict';
import test from 'node:test';
import { mayAdvanceWithoutWrapup, wrapupClockNote } from './wrapup-presence';

const base = {
  hasWrapupTimer: false,
  outcomeCount: 0,
  holdsForLabel: false,
  hasUnsavedNote: false,
};

test('the old straight-through case is unchanged: nothing to do, so move on', () => {
  assert.equal(mayAdvanceWithoutWrapup(base), true);
});

test('a configured countdown always keeps the panel', () => {
  assert.equal(mayAdvanceWithoutWrapup({ ...base, hasWrapupTimer: true }), false);
});

test('outcomes to choose keep the panel even with no clock', () => {
  assert.equal(mayAdvanceWithoutWrapup({ ...base, outcomeCount: 3 }), false);
});

test('a rule that demands a label keeps the panel even with no clock and no codes', () => {
  assert.equal(mayAdvanceWithoutWrapup({ ...base, holdsForLabel: true }), false);
});

test('text the agent has typed is never thrown away by an auto-advance', () => {
  assert.equal(mayAdvanceWithoutWrapup({ ...base, hasUnsavedNote: true }), false);
});

test('a non-numeric outcome count does not accidentally hold the panel', () => {
  assert.equal(
    mayAdvanceWithoutWrapup({ ...base, outcomeCount: Number.NaN as unknown as number }),
    true,
  );
});

test('the clock note is said only when there is no countdown', () => {
  assert.equal(wrapupClockNote(true, true), '');
  assert.match(wrapupClockNote(false, true), /finish when you are ready/);
  assert.equal(wrapupClockNote(false, false), 'No time limit on this wrap-up.');
});
