/* What the audit trail records, and what it should (sheet row 55).
 *
 * Every number and every status code below was read from 104.194.8.181
 * ("reliablesite") on 20 Sep 2026:
 *   - 45 live routers in /var/www/prod/default-api/dist/routers, carrying 640
 *     POST/PUT/PATCH/DELETE registrations between them;
 *   - the AuditTrail middleware is mounted on 7 of them (marker
 *     MCM_AUDIT_TRAIL_V1), covering 96 of those 640;
 *   - 38 rules are written across PEOPLE/ROLE/NUMBER/NUMBER_RELEASE/SITE/
 *     DESK_PHONE/MEDIA;
 *   - the status codes are the ones nginx actually logged against /media/:
 *     302, 204, 200, 422, 401, 404, 403, 502.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('./audit-outcome.build.cjs');

/* The live router inventory. Update it from the box, not from memory. */
const ROUTERS = [
  ['campaignRoute', 90, false], ['aiRoute', 65, false], ['smsV1Route', 64, false],
  ['tenantRoute', 38, false], ['callQueueRoute', 36, false], ['crmRoute', 33, false],
  ['contactRoute', 32, false], ['aiV2Route', 31, false], ['userRoute', 27, true],
  ['didRoute', 24, true], ['authRoute', 20, false], ['siteRoute', 19, true],
  ['IdentityRoute', 16, false], ['didWRoute', 15, false], ['sipDeviceRoute', 11, true],
  ['internalRoute', 10, false], ['faxRoute', 10, false], ['calendarRoute', 9, false],
  ['rolesRoute', 8, true], ['planRoute', 8, false], ['omniRoute', 8, false],
  ['livekitRoute', 7, false], ['mediaRoute', 6, true], ['videoRoute', 6, false],
  ['paymentRoute', 6, false], ['personStateRoute', 5, false], ['v1RouteOld', 4, false],
  ['scimRoute', 4, false], ['inviteRoute', 4, false], ['companyAddonRoute', 4, false],
  ['cardRoute', 4, false], ['trustedDeviceRoute', 3, false], ['validatorRoute', 2, false],
  ['profileSelfRoute', 2, false], ['companySelfRoute', 2, false], ['adminScopeRoute', 2, false],
  ['numberRoute', 1, true], ['globalRoute', 1, false], ['dncRoute', 1, false],
  ['companyLicenseRoute', 1, false], ['billingRoute', 1, false],
  ['provisioningRoute', 0, false], ['logRoute', 0, false], ['auditRoute', 0, false],
  ['ZapierRoute', 0, false],
].map(([router, mutatingRoutes, audited]) => ({ router, mutatingRoutes, audited }));

const RULES = 38;
const LIVE_MEDIA_STATUSES = [200, 204, 302, 401, 403, 404, 422, 502];

/* ------------------------------------------------- today's rule, stated */

test('today the trail records 2xx and nothing else', () => {
  for (const code of [200, 201, 204, 299]) {
    assert.deepEqual(
      { record: A.currentAuditDecision(code).record, outcome: A.currentAuditDecision(code).outcome },
      { record: true, outcome: 'succeeded' },
    );
  }
  for (const code of [302, 400, 401, 403, 404, 422, 500, 502]) {
    assert.equal(A.currentAuditDecision(code).record, false, `${code} is dropped today`);
  }
});

/* ------------------------------------------------------ the intended rule */

test('a redirect is a success — this is the recording-playback defect', () => {
  const decision = A.intendedAuditDecision(302);
  assert.deepEqual(
    { record: decision.record, outcome: decision.outcome },
    { record: true, outcome: 'succeeded' },
  );
  assert.equal(A.currentAuditDecision(302).record, false,
    '661 recording fetches returned 302 in five days and none were recorded');
});

test('being refused is recorded, and recorded as a refusal', () => {
  for (const code of [401, 403]) {
    const decision = A.intendedAuditDecision(code);
    assert.equal(decision.record, true);
    assert.equal(decision.outcome, 'denied');
  }
});

test('a server error is recorded as a failure, not lost as silence', () => {
  for (const code of [500, 502, 503]) {
    const decision = A.intendedAuditDecision(code);
    assert.equal(decision.record, true);
    assert.equal(decision.outcome, 'failed');
  }
});

test('an ordinary client error is not recorded unless the rule asks for it', () => {
  assert.equal(A.intendedAuditDecision(422).record, false);
  assert.equal(A.intendedAuditDecision(404).record, false);
  assert.equal(A.intendedAuditDecision(422, { recordRejections: true }).record, true);
  assert.equal(A.intendedAuditDecision(422, { recordRejections: true }).outcome, 'rejected');
});

test('an unfinished or nonsense status records nothing', () => {
  for (const code of [100, 0, -1, 600, NaN, undefined]) {
    assert.equal(A.intendedAuditDecision(code).record, false, `${code}`);
  }
});

test('success outcomes stay success, so nothing already recorded changes meaning', () => {
  for (const code of [200, 201, 204]) {
    assert.equal(A.intendedAuditDecision(code).outcome, 'succeeded');
  }
});

/* ------------------------------------------------------------------- gap */

test('against the statuses nginx really logged, the gap is exactly four', () => {
  const gap = A.auditDecisionGap(LIVE_MEDIA_STATUSES).map((row) => row.statusCode);
  assert.deepEqual(gap, [302, 401, 403, 502]);
});

test('adding a 500 to that set widens the gap and nothing else', () => {
  const gap = A.auditDecisionGap([...LIVE_MEDIA_STATUSES, 500]).map((row) => row.statusCode);
  assert.deepEqual(gap, [302, 401, 403, 502, 500]);
});

test('rejections join the gap only when a rule opts in', () => {
  const gap = A.auditDecisionGap(LIVE_MEDIA_STATUSES, { recordRejections: true })
    .map((row) => row.statusCode);
  assert.deepEqual(gap, [302, 401, 403, 404, 422, 502]);
});

test('statuses already recorded are not in the gap', () => {
  assert.deepEqual(A.auditDecisionGap([200, 201, 204]), []);
});

test('the outcome column has to exist before any of this is switched on', () => {
  const columns = A.REQUIRED_COLUMNS.map((c) => `${c.table}.${c.column}`);
  assert.deepEqual(columns, ['company_audit_logs.outcome', 'company_audit_logs.status_code']);
});

/* -------------------------------------------------------------- coverage */

test('coverage, measured against the live router inventory', () => {
  const coverage = A.auditCoverage(ROUTERS, RULES);
  assert.equal(coverage.routers, 45);
  assert.equal(coverage.auditedRouters, 7);
  assert.equal(coverage.mutatingRoutes, 640);
  assert.equal(coverage.mutatingRoutesUnderMiddleware, 96);
  assert.equal(coverage.percentRoutersAudited, 16);
  assert.equal(coverage.percentRoutesUnderMiddleware, 15);
  assert.equal(coverage.percentRoutesWithARule, 6);
});

test('the biggest unaudited surfaces, worst first', () => {
  const coverage = A.auditCoverage(ROUTERS, RULES);
  assert.deepEqual(coverage.biggestGaps.slice(0, 6), [
    'campaignRoute', 'aiRoute', 'smsV1Route', 'tenantRoute', 'callQueueRoute', 'crmRoute',
  ]);
  assert.ok(coverage.biggestGaps.includes('authRoute'),
    'sign-in and sign-out are not in the trail at all');
  assert.ok(!coverage.biggestGaps.includes('auditRoute'),
    'a router with no mutations is not a gap');
});

test('a router with the middleware still records only what a rule matches', () => {
  const coverage = A.auditCoverage(ROUTERS, RULES);
  assert.ok(coverage.rules < coverage.mutatingRoutesUnderMiddleware,
    '38 rules under 96 routes: mounting the middleware is not covering the router');
});

test('coverage of an empty inventory is zero, not a division by zero', () => {
  assert.deepEqual(A.auditCoverage([], 0), {
    routers: 0, auditedRouters: 0, mutatingRoutes: 0, mutatingRoutesUnderMiddleware: 0,
    rules: 0, percentRoutersAudited: 0, percentRoutesUnderMiddleware: 0,
    percentRoutesWithARule: 0, biggestGaps: [],
  });
});
