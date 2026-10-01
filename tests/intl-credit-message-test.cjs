#!/usr/bin/env node
// SIP 403 "Insufficient international credit" gets its own message; every other failure keeps today's.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'intl-credit-message-test-'));
const bundle = join(scratch, 'session-status.cjs');

try {
  const built = spawnSync(
    join(root, 'node_modules/.bin/esbuild'),
    ['src/components/dialpad/session-status.ts', '--bundle', '--platform=node', '--format=cjs', '--log-level=warning', `--outfile=${bundle}`],
    { cwd: root, stdio: 'inherit' },
  );
  if (built.status !== 0) throw new Error('esbuild failed');
  const { getDialpadSessionState, isInsufficientInternationalCredit } = require(bundle);

  const failed = (extra) => ({ status: 'failed', cause: 'Rejected', hasAnswered: false, ...extra });
  const CREDIT = {
    label: 'Not enough credit for international calls',
    tone: 'failed',
    detail: 'Add funds to your balance to call this number.',
    notice: 'insufficient-international-credit',
  };
  const BARRED = { label: 'Not allowed', tone: 'failed', detail: 'This destination is barred for your account.' };

  // 403 with the credit reason on the response line (JsSIP message.reason_phrase).
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 403, sipReasonPhrase: 'Insufficient international credit' })), CREDIT);
  // Case-insensitive, and found inside a longer phrase.
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 403, sipReasonPhrase: 'Forbidden - INSUFFICIENT INTERNATIONAL CREDIT' })), CREDIT);
  // Only on the Reason header, with a plain "Forbidden" response phrase.
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 403, sipReasonPhrase: 'Forbidden', sipReasonHeaderText: 'Insufficient international credit' })), CREDIT);
  // The ended-without-answer path gets the same words.
  assert.deepEqual(
    getDialpadSessionState({ status: 'ended', hasAnswered: false, sipStatusCode: 403, sipReasonHeaderText: 'insufficient international credit' }),
    { ...CREDIT, tone: 'ended' },
  );

  // Any other 403 keeps today's message.
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 403, sipReasonPhrase: 'Forbidden' })), BARRED);
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 403 })), BARRED);
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 403, sipReasonHeaderText: 'Destination barred' })), BARRED);

  // The credit text on a non-403 changes nothing.
  const creditText = { sipReasonPhrase: 'Insufficient international credit', sipReasonHeaderText: 'Insufficient international credit' };
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 486, ...creditText })), { label: 'Busy', tone: 'ended', detail: 'They are on another call.' });
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 480, ...creditText })), { label: 'Unavailable', tone: 'failed', detail: 'Their phone is switched off or unreachable.' });
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 486 })), { label: 'Busy', tone: 'ended', detail: 'They are on another call.' });
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 480 })), { label: 'Unavailable', tone: 'failed', detail: 'Their phone is switched off or unreachable.' });
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 404 })), { label: 'Number not found', tone: 'failed', detail: 'The number does not exist on the network.' });
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 503, ...creditText })), { label: 'Service unavailable', tone: 'failed', detail: 'The carrier is refusing calls right now. Worth trying again shortly.' });
  assert.deepEqual(getDialpadSessionState(failed({ sipStatusCode: 509, sipReasonPhrase: 'Odd' })), { label: 'Declined (509)', tone: 'failed', detail: 'Odd' });
  assert.deepEqual(getDialpadSessionState({ status: 'ended', hasAnswered: true, sipStatusCode: 403, eventOriginator: 'remote', ...creditText }), { label: 'They hung up', tone: 'ended' });

  assert.equal(isInsufficientInternationalCredit(null), false);
  assert.equal(isInsufficientInternationalCredit({ sipStatusCode: 402, sipReasonPhrase: 'Insufficient international credit' }), false);

  console.log('intl-credit-message: 403 credit reason and unchanged codes all pass.');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
