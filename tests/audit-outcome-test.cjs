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

/* ============================================================ Lane U, row 55
 *
 * The ordering gate. Every value below was read from 104.194.8.181 on
 * 20 Sep 2026:
 *   - `company_audit_logs` exists in exactly ONE database, the central
 *     `mycountrymobile_db`, with 13 columns; control, `call_history` is in 83
 *     tenant databases and `company_settings` in 82;
 *   - neither `outcome` nor `status_code` is among those 13;
 *   - the live dist still holds `statusCode < 200` (1 hit),
 *     `MCM_AUDIT_OUTCOME_V1` appears in 0 dist files and `auditOutcome` in 0,
 *     against a control of `MCM_AUDIT_TRAIL_V1` in 16.
 */

/* The 13 columns, in the order the database returned them. */
const LIVE_COLUMNS = [
  'id', 'uuid', 'company_uuid', 'actor_uuid', 'actor_role', 'acting_for_uuid',
  'action', 'entity_type', 'entity_uuid', 'summary', 'changes', 'client_ip',
  'created_at',
];

const LIVE_STATE = {
  columns: LIVE_COLUMNS,
  middlewareDeployed: false,
  migrationRecorded: false,
};

test('the live box today: the columns go first, and nothing is wrong yet', () => {
  const gate = A.auditRolloutGate(LIVE_STATE);
  assert.equal(gate.verdict, 'COLUMNS FIRST');
  assert.deepEqual(gate.missingColumns, ['outcome', 'status_code']);
  assert.ok(gate.nextSteps.length >= 3);
});

test('control: the live column list really is 13 and really lacks both', () => {
  assert.equal(LIVE_COLUMNS.length, 13);
  assert.ok(LIVE_COLUMNS.includes('changes'), 'a column that IS there, so the list is real');
  assert.ok(!LIVE_COLUMNS.includes('outcome'));
  assert.ok(!LIVE_COLUMNS.includes('status_code'));
});

test('the dangerous state is named, and named first', () => {
  const gate = A.auditRolloutGate({ ...LIVE_STATE, middlewareDeployed: true });
  assert.equal(gate.verdict, 'UNSAFE — ALREADY RECORDING');
  assert.ok(
    gate.nextSteps.some((step) => /remove rows/i.test(step)),
    'it must say the rows already written have to be dealt with',
  );
});

test('half a migration is still COLUMNS FIRST — only one of the two arrived', () => {
  const gate = A.auditRolloutGate({
    columns: [...LIVE_COLUMNS, 'outcome'],
    middlewareDeployed: false,
    migrationRecorded: true,
  });
  assert.equal(gate.verdict, 'COLUMNS FIRST');
  assert.deepEqual(gate.missingColumns, ['status_code']);
});

test('columns present and the migration recorded is SAFE', () => {
  const gate = A.auditRolloutGate({
    columns: [...LIVE_COLUMNS, 'outcome', 'status_code'],
    middlewareDeployed: false,
    migrationRecorded: true,
  });
  assert.equal(gate.verdict, 'SAFE');
  assert.deepEqual(gate.nextSteps, []);
});

test('columns present with no migration behind them is UNPROVEN, not SAFE', () => {
  const gate = A.auditRolloutGate({
    columns: [...LIVE_COLUMNS, 'outcome', 'status_code'],
    middlewareDeployed: true,
    migrationRecorded: false,
  });
  assert.equal(gate.verdict, 'UNPROVEN', 'the next environment may not have them');
});

test('the gate never throws on a missing or malformed state', () => {
  for (const bad of [{}, { columns: null }, { columns: 'outcome' }]) {
    assert.equal(A.auditRolloutGate(bad).verdict, 'COLUMNS FIRST');
  }
});

/* ------------------------------------------- what the change actually buys */

/* Re-measured by Lane U over the whole retained nginx window on 181 — every
   `/recording/` request across access.log and its rotations, 20 Sep 2026:
     780 x 302, 482 x 204, 10 x 401, 3 x 403, 1 x 404, and nothing else.
   Control: 3,686 lines matching /api/media/ in the same files.
   Lane F's 661 x 302 was the narrower 15-19 Sep window; the 10 and the 3 agree
   exactly. `default-api/src/helpers/auditOutcome.ts` on 215 says "4 x 401",
   which disagrees with both — worth settling before that comment is trusted. */
const LIVE_MEDIA_COUNTS = { 204: 482, 302: 780, 401: 10, 403: 3, 404: 1 };

test('the recording route gains 793 rows, and says what each one is', () => {
  const gained = A.rowsGainedFrom(LIVE_MEDIA_COUNTS);
  assert.equal(gained.gained, 780 + 10 + 3);
  assert.deepEqual(gained.byStatus, [
    { statusCode: 302, count: 780, outcome: 'succeeded' },
    { statusCode: 401, count: 10, outcome: 'denied' },
    { statusCode: 403, count: 3, outcome: 'denied' },
  ]);
});

test('control: the 482 x 204 already recorded are NOT counted as a gain', () => {
  const gained = A.rowsGainedFrom(LIVE_MEDIA_COUNTS);
  assert.ok(!gained.byStatus.some((row) => row.statusCode === 204));
});

test('ordinary rejections are excluded until a rule opts in, then they appear', () => {
  assert.ok(!A.rowsGainedFrom(LIVE_MEDIA_COUNTS).byStatus.some((r) => r.statusCode === 404));
  const opted = A.rowsGainedFrom(LIVE_MEDIA_COUNTS, { recordRejections: true });
  assert.deepEqual(
    opted.byStatus.filter((r) => r.statusCode === 404),
    [{ statusCode: 404, count: 1, outcome: 'rejected' }],
  );
});

test('an empty or absent log is a gain of nothing, not a crash', () => {
  for (const input of [{}, null, undefined]) {
    assert.deepEqual(A.rowsGainedFrom(input), { gained: 0, byStatus: [] });
  }
});
