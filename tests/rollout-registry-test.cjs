/* The migration registry, cohorts, completion, rollback and "is it live?"
 * (sheet row 58).
 *
 * The fixtures below are real shapes read from 104.194.8.181 ("reliablesite")
 * on 20 Sep 2026, not invented ones:
 *   - tenant database names are the real `mcm_<epoch-ms>` form;
 *   - `mcm_1789647117826` is the one tenant of 83 with no `company_settings`;
 *   - 25 of 83 tenants carry `report_schedules`, which is the drift the cohort
 *     and completion rules have to be able to describe.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const R = require('./rollout-registry.build.cjs');

/* Six real tenant database names, plus the odd one out. */
const TENANTS = [
  'mcm_1785148080251', 'mcm_1785223442786', 'mcm_1785257916402',
  'mcm_1785260132019', 'mcm_1785284526918', 'mcm_1785312032037',
  'mcm_1789647117826',
];

const GOOD = Object.freeze({
  id: '20260915000000-call-history-ingest-columns',
  title: 'call_history: the columns the CDR ingest writes',
  scope: 'tenant',
  verify: "describeTable('call_history') has vm_target_extension",
  reversible: true,
  undo: 'ALTER TABLE call_history DROP COLUMN vm_target_extension',
  marker: { target: 'vm_target_extension', absentFrom: 'no vm column' },
  approvedBy: 'owner',
  cohorts: [{ name: 'canary', percent: 15 }, { name: 'all', percent: 100 }],
});

const record = (overrides) => ({ ...GOOD, ...overrides });

/* ------------------------------------------------ the record must be complete */

test('a complete migration record validates', () => {
  assert.deepEqual(R.validateMigrationRecord(GOOD), { ok: true, problems: [] });
});

test('the id must carry a sortable timestamp, like every file in migrations/', () => {
  const { ok, problems } = R.validateMigrationRecord(record({ id: 'add-some-columns' }));
  assert.equal(ok, false);
  assert.ok(problems.some((p) => /id must look like/.test(p)));
});

test('a migration with no verify is rejected — this is the 15 Sep incident', () => {
  const { ok, problems } = R.validateMigrationRecord(record({ verify: '   ' }));
  assert.equal(ok, false);
  assert.ok(problems.some((p) => /verify is required/.test(p)));
});

test('reversible without an undo is rejected', () => {
  const { problems } = R.validateMigrationRecord(record({ undo: null }));
  assert.ok(problems.some((p) => /must carry its undo/.test(p)));
});

test('irreversible must say why, and must not smuggle an undo', () => {
  const noReason = R.validateMigrationRecord(record({ reversible: false, undo: null }));
  assert.ok(noReason.problems.some((p) => /must say why/.test(p)));
  const bothWays = R.validateMigrationRecord(
    record({ reversible: false, irreversibleBecause: 'drops data' }),
  );
  assert.ok(bothWays.problems.some((p) => /must not carry an undo/.test(p)));
  assert.deepEqual(
    R.validateMigrationRecord(record({ reversible: false, undo: null, irreversibleBecause: 'drops data' })),
    { ok: true, problems: [] },
  );
});

test('a marker present in both versions is rejected as undiscriminating', () => {
  const { problems } = R.validateMigrationRecord(
    record({ marker: { target: 'call_history', absentFrom: 'call_history' } }),
  );
  assert.ok(problems.some((p) => /not discriminating/.test(p)));
});

test('an unapproved migration is not a migration record', () => {
  const { problems } = R.validateMigrationRecord(record({ approvedBy: '' }));
  assert.ok(problems.some((p) => /approvedBy is required/.test(p)));
});

test('cohorts must widen, be uniquely named, and end at everybody', () => {
  const narrowing = R.validateMigrationRecord(
    record({ cohorts: [{ name: 'a', percent: 50 }, { name: 'b', percent: 10 }, { name: 'c', percent: 100 }] }),
  );
  assert.ok(narrowing.problems.some((p) => /goes backwards/.test(p)));

  const duplicated = R.validateMigrationRecord(
    record({ cohorts: [{ name: 'a', percent: 50 }, { name: 'a', percent: 100 }] }),
  );
  assert.ok(duplicated.problems.some((p) => /duplicate cohort name/.test(p)));

  const neverFinishes = R.validateMigrationRecord(
    record({ cohorts: [{ name: 'canary', percent: 15 }, { name: 'half', percent: 50 }] }),
  );
  assert.ok(neverFinishes.problems.some((p) => /must reach 100 percent/.test(p)));

  const bothKinds = R.validateMigrationRecord(
    record({ cohorts: [{ name: 'a', percent: 50, targets: ['x'] }] }),
  );
  assert.ok(bothKinds.problems.some((p) => /not both/.test(p)));

  assert.ok(R.validateMigrationRecord(record({ cohorts: [] })).problems
    .some((p) => /at least one cohort/.test(p)));
});

test('an explicit final cohort is allowed to stand in for 100 percent', () => {
  assert.equal(
    R.validateMigrationRecord(record({ cohorts: [{ name: 'named', targets: TENANTS }] })).ok,
    true,
  );
});

/* ------------------------------------------------------------------ cohorts */

test('cohorts are cumulative: a later stage contains the earlier one', () => {
  const [canary, all] = R.resolveCohorts(TENANTS, GOOD.cohorts, GOOD.id);
  assert.equal(canary.targets.length, 2, '15% of 7 tenants, rounded up');
  assert.equal(all.targets.length, 7);
  for (const tenant of canary.targets) assert.ok(all.targets.includes(tenant));
  assert.deepEqual(all.targets.slice(0, 2), canary.targets, 'the canary keeps its place at the front');
});

test('the same seed always picks the same canary', () => {
  const once = R.resolveCohorts(TENANTS, GOOD.cohorts, GOOD.id)[0].targets;
  const shuffled = [...TENANTS].reverse();
  const again = R.resolveCohorts(shuffled, GOOD.cohorts, GOOD.id)[0].targets;
  assert.deepEqual(again, once, 'input order must not change who is in the canary');
});

test('a different migration gets a different canary, so one tenant is not always first', () => {
  const a = R.resolveCohorts(TENANTS, GOOD.cohorts, 'migration-a')[0].targets;
  const b = R.resolveCohorts(TENANTS, GOOD.cohorts, 'migration-b')[0].targets;
  assert.notDeepEqual(a, b);
});

test('an explicit cohort can name the tenant everyone forgets', () => {
  const plans = [{ name: 'the-odd-one', targets: ['mcm_1789647117826'] }, { name: 'all', percent: 100 }];
  const [odd, all] = R.resolveCohorts(TENANTS, plans, GOOD.id);
  assert.deepEqual(odd.targets, ['mcm_1789647117826']);
  assert.equal(all.targets[0], 'mcm_1789647117826', 'named targets stay at the front of the order');
  assert.equal(new Set(all.targets).size, 7, 'no tenant is listed twice');
});

/* --------------------------------------------------------- applied ≠ complete */

const receipt = (target, fields) => ({
  target, migration: GOOD.id, host: '104.194.8.181', ...fields,
});

test('applied is not complete', () => {
  const receipts = TENANTS.map((t) => receipt(t, { appliedAt: '2026-09-20T07:00:00Z' }));
  const status = R.rolloutStatus(GOOD, TENANTS, receipts);
  assert.equal(status.applied.length, 7);
  assert.equal(status.verified.length, 0);
  assert.equal(status.complete, false, 'every tenant applied and still not done');
  assert.equal(status.percentVerified, 0);
});

test('complete means every target in scope carries a verified receipt', () => {
  const receipts = TENANTS.map((t) =>
    receipt(t, { appliedAt: '2026-09-20T07:00:00Z', verifiedAt: '2026-09-20T07:01:00Z' }));
  const status = R.rolloutStatus(GOOD, TENANTS, receipts);
  assert.equal(status.complete, true);
  assert.equal(status.percentVerified, 100);
  assert.deepEqual(status.pending, []);
});

test('a tenant with no receipt at all is pending, not assumed done', () => {
  const receipts = TENANTS.slice(0, 6).map((t) => receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' }));
  const status = R.rolloutStatus(GOOD, TENANTS, receipts);
  assert.deepEqual(status.pending, ['mcm_1789647117826']);
  assert.equal(status.complete, false);
  assert.equal(status.percentVerified, 85);
});

test('a receipt written from anywhere but the runtime host does not count', () => {
  const receipts = TENANTS.map((t) =>
    receipt(t, { verifiedAt: '2026-09-20T07:01:00Z', host: '142.93.121.121' }));
  const status = R.rolloutStatus(GOOD, TENANTS, receipts);
  assert.equal(status.verified.length, 0);
  assert.equal(status.pending.length, 7, 'the retired host proves nothing about the live one');
});

test('a receipt for a tenant nobody planned shows up rather than being dropped', () => {
  const receipts = [
    ...TENANTS.map((t) => receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' })),
    receipt('mcm_9999999999999', { verifiedAt: '2026-09-20T07:01:00Z' }),
  ];
  assert.deepEqual(R.rolloutStatus(GOOD, TENANTS, receipts).unexpected, ['mcm_9999999999999']);
});

test('receipts for another migration are ignored', () => {
  const receipts = TENANTS.map((t) => ({
    ...receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' }),
    migration: '20260916120000-central-identity-profile-outbox',
  }));
  assert.equal(R.rolloutStatus(GOOD, TENANTS, receipts).pending.length, 7);
});

test('the newest receipt wins, so a repaired tenant reads as verified', () => {
  const receipts = [
    receipt('mcm_1785148080251', { failedAt: '2026-09-20T07:00:00Z', error: 'Unknown column' }),
    receipt('mcm_1785148080251', { appliedAt: '2026-09-20T08:00:00Z', verifiedAt: '2026-09-20T08:01:00Z' }),
  ];
  const status = R.rolloutStatus(GOOD, ['mcm_1785148080251'], receipts);
  assert.equal(status.blocked, false);
  assert.equal(status.complete, true);
});

test('one failure blocks the rollout', () => {
  const receipts = [
    ...TENANTS.slice(0, 6).map((t) => receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' })),
    receipt('mcm_1789647117826', { failedAt: '2026-09-20T07:02:00Z', error: "Unknown column 'vm_target_extension'" }),
  ];
  const status = R.rolloutStatus(GOOD, TENANTS, receipts);
  assert.equal(status.blocked, true);
  assert.deepEqual(status.failed, ['mcm_1789647117826']);
  assert.equal(status.complete, false);
});

/* ------------------------------------------------------------- next action */

const cohortsOf = () => R.resolveCohorts(TENANTS, GOOD.cohorts, GOOD.id);

test('with nothing done, the next action is the canary and only the canary', () => {
  const status = R.rolloutStatus(GOOD, TENANTS, []);
  const next = R.nextAction(status, cohortsOf());
  assert.equal(next.action, 'apply');
  assert.equal(next.cohort, 'canary');
  assert.equal(next.targets.length, 2);
});

test('an applied canary is asked to be verified before the rollout widens', () => {
  const canary = cohortsOf()[0].targets;
  const receipts = canary.map((t) => receipt(t, { appliedAt: '2026-09-20T07:00:00Z' }));
  const next = R.nextAction(R.rolloutStatus(GOOD, TENANTS, receipts), cohortsOf());
  assert.equal(next.action, 'verify');
  assert.equal(next.cohort, 'canary');
  assert.deepEqual(next.targets, canary);
});

test('a verified canary widens to the next cohort', () => {
  const canary = cohortsOf()[0].targets;
  const receipts = canary.map((t) => receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' }));
  const next = R.nextAction(R.rolloutStatus(GOOD, TENANTS, receipts), cohortsOf());
  assert.equal(next.action, 'apply');
  assert.equal(next.cohort, 'all');
  assert.equal(next.targets.length, 5);
});

test('a failure turns the next action into a rollback, not a wider rollout', () => {
  const receipts = [receipt(TENANTS[0], { failedAt: '2026-09-20T07:02:00Z' })];
  const next = R.nextAction(R.rolloutStatus(GOOD, TENANTS, receipts), cohortsOf());
  assert.equal(next.action, 'rollback');
  assert.deepEqual(next.targets, [TENANTS[0]]);
});

test('everything verified reads as done', () => {
  const receipts = TENANTS.map((t) => receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' }));
  assert.equal(R.nextAction(R.rolloutStatus(GOOD, TENANTS, receipts), cohortsOf()).action, 'done');
});

/* ---------------------------------------------------------------- rollback */

test('rollback undoes only what was touched, newest cohort first', () => {
  const receipts = TENANTS.slice(0, 3).map((t) => receipt(t, { verifiedAt: '2026-09-20T07:01:00Z' }));
  const plan = R.rollbackPlan(GOOD, R.rolloutStatus(GOOD, TENANTS, receipts));
  assert.equal(plan.can, true);
  assert.equal(plan.targets.length, 3);
  assert.deepEqual(plan.targets, TENANTS.slice(0, 3).reverse());
  assert.equal(plan.order, 'reverse-cohort');
});

test('an irreversible migration refuses, and says why', () => {
  const irreversible = record({ reversible: false, undo: null, irreversibleBecause: 'the old column is dropped' });
  const receipts = [receipt(TENANTS[0], { verifiedAt: '2026-09-20T07:01:00Z' })];
  const plan = R.rollbackPlan(irreversible, R.rolloutStatus(GOOD, TENANTS, receipts));
  assert.equal(plan.can, false);
  assert.match(plan.why, /old column is dropped/);
});

test('rolling back a rollout nobody started is refused', () => {
  const plan = R.rollbackPlan(GOOD, R.rolloutStatus(GOOD, TENANTS, []));
  assert.equal(plan.can, false);
  assert.match(plan.why, /nothing to roll back/);
});

/* --------------------------------------------------------- is it live? */

const probe = (overrides) => ({
  host: '104.194.8.181',
  markerFoundOnDisk: true,
  markerInTargetVersion: true,
  markerInPreviousVersion: false,
  controlFound: true,
  processStartedAt: '2026-09-20T07:46:18Z',
  fileModifiedAt: '2026-09-19T13:50:00Z',
  ...overrides,
});

test('marker present, control passed, process newer than the file: LIVE', () => {
  assert.equal(R.livenessVerdict(probe()).verdict, 'LIVE');
});

test('the retired host proves nothing, however good the evidence looks', () => {
  const verdict = R.livenessVerdict(probe({ host: '142.93.121.121' }));
  assert.equal(verdict.verdict, 'UNPROVEN');
  assert.match(verdict.because, /retired/);
});

test('the source host is not the runtime host', () => {
  assert.equal(R.livenessVerdict(probe({ host: '134.119.214.215' })).verdict, 'UNPROVEN');
});

test('a host that is not on the platform map is refused', () => {
  assert.equal(R.livenessVerdict(probe({ host: '167.99.4.91' })).verdict, 'UNPROVEN');
});

test('a search with no control cannot prove absence OR presence', () => {
  const verdict = R.livenessVerdict(probe({ controlFound: false, markerFoundOnDisk: false }));
  assert.equal(verdict.verdict, 'UNPROVEN');
  assert.match(verdict.because, /control/);
});

test('a marker in both versions decides nothing', () => {
  const verdict = R.livenessVerdict(probe({ markerInPreviousVersion: true }));
  assert.equal(verdict.verdict, 'UNPROVEN');
  assert.match(verdict.because, /both versions/);
});

test('a marker missing from the version being proved is a bad probe, not a NOT_LIVE', () => {
  assert.equal(R.livenessVerdict(probe({ markerInTargetVersion: false })).verdict, 'UNPROVEN');
});

test('absent marker with a working control and a good probe: NOT_LIVE', () => {
  const verdict = R.livenessVerdict(probe({ markerFoundOnDisk: false }));
  assert.equal(verdict.verdict, 'NOT_LIVE');
});

test('patched on disk but the process is older: UNPROVEN, never LIVE', () => {
  const verdict = R.livenessVerdict(probe({
    processStartedAt: '2026-09-19T10:00:00Z',
    fileModifiedAt: '2026-09-19T13:50:00Z',
  }));
  assert.equal(verdict.verdict, 'UNPROVEN');
  assert.match(verdict.because, /not yet running/);
});

test('a process started at the same second as the file is not proof', () => {
  const same = '2026-09-19T13:50:00Z';
  assert.equal(
    R.livenessVerdict(probe({ processStartedAt: same, fileModifiedAt: same })).verdict,
    'UNPROVEN',
  );
});

test('an unreadable timestamp is UNPROVEN rather than a guess', () => {
  assert.equal(R.livenessVerdict(probe({ processStartedAt: 'recently' })).verdict, 'UNPROVEN');
});

test('the host map is the one in docs/PLATFORM-MAP.md', () => {
  assert.equal(R.KNOWN_HOSTS['104.194.8.181'], 'runtime');
  assert.equal(R.KNOWN_HOSTS['134.119.214.215'], 'source');
  assert.equal(R.KNOWN_HOSTS['142.93.121.121'], 'retired');
});
