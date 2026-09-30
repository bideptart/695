import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNLABELLED_WRAPUP_OUTCOME,
  WRAPUP_MODES,
  holdsForLabel,
  systemOutcomeOnTimeout,
  wrapupVerdict,
} from './wrapup-rule';

test('only the untimed required mode holds an unlabelled agent; every timed mode moves on', () => {
  assert.equal(holdsForLabel(WRAPUP_MODES.MANDATORY), true);
  /* 12 Sep: this used to be true, which held the agent at 0:00 on the very
     mode the wizard describes as "moves on when time runs out". */
  assert.equal(holdsForLabel(WRAPUP_MODES.MANDATORY_TIMEOUT), false);
  assert.equal(holdsForLabel('mandatory_timeout'), false);
  assert.equal(holdsForLabel(WRAPUP_MODES.MANDATORY_FORCED_TIMEOUT), false);
  assert.equal(holdsForLabel(WRAPUP_MODES.OPTIONAL), false);
  assert.equal(holdsForLabel(WRAPUP_MODES.AGENT_REQUESTED), false);
});

test('an unreadable rule behaves as the default (required, moves on when time runs out)', () => {
  assert.equal(holdsForLabel(undefined), false);
  assert.equal(holdsForLabel('whatever'), false);
});

test('a timed required wrap-up records the server\'s own unlabelled outcome', () => {
  assert.equal(systemOutcomeOnTimeout(WRAPUP_MODES.MANDATORY_TIMEOUT), UNLABELLED_WRAPUP_OUTCOME);
  assert.equal(
    systemOutcomeOnTimeout(WRAPUP_MODES.MANDATORY_FORCED_TIMEOUT),
    UNLABELLED_WRAPUP_OUTCOME,
  );
  assert.equal(systemOutcomeOnTimeout('mandatory_timeout'), UNLABELLED_WRAPUP_OUTCOME);
  /* An unreadable mode falls back to MANDATORY_TIMEOUT, so it records too. */
  assert.equal(systemOutcomeOnTimeout('whatever'), UNLABELLED_WRAPUP_OUTCOME);
});

test('modes that never asked for a label record nothing', () => {
  assert.equal(systemOutcomeOnTimeout(WRAPUP_MODES.OPTIONAL), null);
  assert.equal(systemOutcomeOnTimeout(WRAPUP_MODES.AGENT_REQUESTED), null);
  /* No timer to run out on. */
  assert.equal(systemOutcomeOnTimeout(WRAPUP_MODES.MANDATORY), null);
});

test('the recorded outcome is the word campaign-api already reads as "not labelled"', () => {
  /* campaign-api dispositionKind(): /^no\s*disposition$/i -> NONE, which
     settles the lead exactly as an unlabelled call does. */
  assert.match(UNLABELLED_WRAPUP_OUTCOME, /^no\s*disposition$/i);
});

test('the verdict itself is unchanged: expiry alone still ends a timed mandatory wrap-up', () => {
  const expired = wrapupVerdict({
    mode: WRAPUP_MODES.MANDATORY_TIMEOUT,
    totalSeconds: 15,
    elapsedSeconds: 15,
    hasDisposition: false,
  });
  assert.equal(expired.autoClose, true);
  assert.equal(expired.mayLeave, true);
  const labelled = wrapupVerdict({
    mode: WRAPUP_MODES.MANDATORY,
    totalSeconds: 0,
    elapsedSeconds: 99,
    hasDisposition: true,
  });
  assert.equal(labelled.mayLeave, true);
  assert.equal(labelled.autoClose, false);
});
