/* The backend twin of src/lib/audit-outcome.ts, tested as itself.
 *
 * tests/audit-outcome-test.cjs proves the SPECIFICATION. This file proves the
 * thing that will actually run on 104.194.8.181 agrees with it, because a
 * specification and an implementation that were never compared are two
 * opinions, not one answer.
 *
 * It requires the real file the patch installs. No database, no Express.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const A = require(path.join(__dirname, '..', 'install', 'helpers', 'auditOutcome.js'));

/* The statuses nginx really logged against /api/media/ on 181, 15-19 Sep. */
const LIVE_MEDIA_STATUSES = [200, 204, 302, 401, 403, 404, 422, 502];

/** What the live middleware did before this change, restated so the fix can be
 *  tested as a difference rather than asserted as an improvement. */
const oldRule = (code) => !(code < 200 || code >= 300);

test('a redirect is a success — this is the recording-playback defect', () => {
  const decision = A.auditDecision(302);
  assert.equal(decision.record, true);
  assert.equal(decision.outcome, 'succeeded');
  assert.equal(oldRule(302), false,
    '661 recording fetches returned 302 in five days and none were recorded');
});

test('being refused is recorded, and recorded as a refusal', () => {
  for (const code of [401, 403]) {
    const decision = A.auditDecision(code);
    assert.equal(decision.record, true, `${code} is recorded`);
    assert.equal(decision.outcome, 'denied', `${code} is a denial`);
  }
});

test('a server error is recorded as a failure, not lost as silence', () => {
  for (const code of [500, 502, 503]) {
    const decision = A.auditDecision(code);
    assert.equal(decision.record, true);
    assert.equal(decision.outcome, 'failed');
  }
});

test('an ordinary client error is not recorded unless the rule asks for it', () => {
  assert.equal(A.auditDecision(422).record, false);
  assert.equal(A.auditDecision(404).record, false);
  assert.equal(A.auditDecision(422, { recordRejections: true }).record, true);
  assert.equal(A.auditDecision(422, { recordRejections: true }).outcome, 'rejected');
});

test('an unfinished or nonsense status records nothing', () => {
  for (const code of [100, 0, -1, 600, NaN, undefined, null, 'x', {}]) {
    assert.equal(A.auditDecision(code).record, false, `${String(code)}`);
  }
});

test('success stays success, so nothing already recorded changes meaning', () => {
  for (const code of [200, 201, 204, 299]) {
    assert.equal(A.auditDecision(code).record, true);
    assert.equal(A.auditDecision(code).outcome, 'succeeded');
  }
});

test('the dist helper agrees with the specification on every live status', () => {
  const expected = {
    200: ['succeeded', true], 204: ['succeeded', true], 302: ['succeeded', true],
    401: ['denied', true], 403: ['denied', true],
    404: ['rejected', false], 422: ['rejected', false],
    502: ['failed', true],
  };
  for (const code of LIVE_MEDIA_STATUSES) {
    const decision = A.auditDecision(code);
    assert.deepEqual([decision.outcome, decision.record], expected[code], `status ${code}`);
  }
});

test('the gap this patch closes is exactly four of those eight statuses', () => {
  const gap = LIVE_MEDIA_STATUSES.filter((code) => A.auditDecision(code).record !== oldRule(code));
  assert.deepEqual(gap, [302, 401, 403, 502]);
});

/* -------------------------------------------------- what reaches the column */

test('outcome is never null and never an unknown word', () => {
  assert.equal(A.normaliseOutcome('denied'), 'denied');
  assert.equal(A.normaliseOutcome('failed'), 'failed');
  assert.equal(A.normaliseOutcome('rejected'), 'rejected');
  for (const bad of [null, undefined, '', 'DENIED', 'partially-denied', 42, {}]) {
    assert.equal(A.normaliseOutcome(bad), 'succeeded', `${String(bad)} falls back`);
  }
});

test('outcome always fits VARCHAR(12)', () => {
  for (const word of A.AUDIT_OUTCOMES) assert.ok(word.length <= 12, word);
});

test('status_code is an HTTP status or nothing', () => {
  assert.equal(A.normaliseStatusCode(302), 302);
  assert.equal(A.normaliseStatusCode('403'), 403);
  assert.equal(A.normaliseStatusCode(200.9), 200);
  for (const bad of [null, undefined, NaN, 'abc', 99, 600, -1, 70000]) {
    assert.equal(A.normaliseStatusCode(bad), null, `${String(bad)} is not a status`);
  }
});

test('the list of outcomes cannot be edited at runtime', () => {
  assert.throws(() => { A.AUDIT_OUTCOMES.push('invented'); });
  assert.equal(A.AUDIT_OUTCOMES.length, 4);
});
