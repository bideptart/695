import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PREVIEW_END_REASON_WORDS,
  previewSkipReason,
  readPreviewEndReason,
} from './preview-event-reason';

test('the countdown reaching zero is a timeout, not an agent skip', () => {
  assert.equal(previewSkipReason('NOT_DIALED'), 'timeout');
  assert.equal(previewSkipReason('not_dialed'), 'timeout');
  assert.equal(previewSkipReason(' NOT_DIALED '), 'timeout');
});

test('a person pressing Skip is an agent skip', () => {
  assert.equal(previewSkipReason('SKIPPED'), 'agent');
  /* The handler defaults to SKIPPED, so an omitted status is a person. */
  assert.equal(previewSkipReason(undefined), 'agent');
  assert.equal(previewSkipReason(''), 'agent');
});

test('reading a stored row: only the two known words, never a guess', () => {
  assert.equal(readPreviewEndReason('timeout'), 'timeout');
  assert.equal(readPreviewEndReason('AGENT'), 'agent');
  /* Rows written before the field existed. */
  assert.equal(readPreviewEndReason(undefined), '');
  assert.equal(readPreviewEndReason(null), '');
  assert.equal(readPreviewEndReason(''), '');
  /* Anything else is unknown rather than quietly counted as one of them. */
  assert.equal(readPreviewEndReason('NOT_DIALED'), '');
  assert.equal(readPreviewEndReason(42), '');
});

test('the words on a screen never show the wire status', () => {
  assert.ok(!PREVIEW_END_REASON_WORDS.timeout.includes('NOT_DIALED'));
  assert.ok(!PREVIEW_END_REASON_WORDS.agent.includes('SKIPPED'));
});
