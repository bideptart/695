// Provisioning: the read-only observer that classifies every tenant database,
// and the state machine that records which step a sign-up stopped at.
//
// Measured on 134.119.214.215 ("215"), container pa-test-int. Never 181, and
// the live sign-up in default-api is not changed by any of this.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  control,
  dropTenants,
  exec,
  main,
  makeTenant,
  resetPa8,
  shutdownPa8,
  TEST_DB,
} from './pa8-harness';
import { call, makeAdminAndSignIn, startServer, type TestAdmin, type TestServer } from './harness';
import { one, rows } from '../../src/db/query';
import { observe, runObserver } from '../../src/modules/provisioning/observer';
import {
  clearSteps,
  createJob,
  readJob,
  registerStep,
  rollbackJob,
  runJob,
  STEP_ORDER,
} from '../../src/modules/provisioning/executor';
import { LiveModeRefused, registerTestHandlers } from '../../src/modules/provisioning/steps';

const names = [
  'pa8t_prov_ok1',
  'pa8t_prov_ok2',
  'pa8t_prov_half',
  'pa8t_prov_narrow',
  'pa8t_prov_orphan',
  'pa8t_prov_stray',
];

let server: TestServer;
let owner: TestAdmin;
let ops: TestAdmin;
let l1: TestAdmin;

describe('the tenant database observer', () => {
  before(async () => {
    await resetPa8();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa8-prov-owner@example.com', roleKey: 'platform_owner' });
    ops = await makeAdminAndSignIn(server, { email: 'pa8-prov-ops@example.com', roleKey: 'network_ops' });
    l1 = await makeAdminAndSignIn(server, { email: 'pa8-prov-l1@example.com', roleKey: 'support_l1' });

    await makeTenant({ name: 'pa8t_prov_ok1' });
    await makeTenant({ name: 'pa8t_prov_ok2' });
    // The real finding from 181: a live company whose database has neither
    // company_settings table, produced by the 20260903 migration.
    await makeTenant({
      name: 'pa8t_prov_half',
      omitTables: ['company_settings', 'company_settings_history'],
    });
    // The 15 September case: a tenant born without the ingest columns.
    await makeTenant({
      name: 'pa8t_prov_narrow',
      omitColumns: ['vm_target_extension', 'mos'],
      narrowColumns: ['caller_id_number', 'hangup_cause'],
    });
    await makeTenant({ name: 'pa8t_prov_orphan', deleted: true });
    await makeTenant({ name: 'pa8t_prov_nodb', noDatabase: true });

    // A schema no company row names.
    const conn = await (await import('./pa8-harness')).rootConnection();
    try {
      await conn.query('CREATE DATABASE IF NOT EXISTS `pa8t_prov_stray` CHARACTER SET utf8mb4');
      await conn.query(
        'CREATE TABLE IF NOT EXISTS `pa8t_prov_stray`.call_history (id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY)',
      );
    } finally {
      await conn.end();
    }
  });

  after(async () => {
    await server.stop();
    await dropTenants(names);
    await shutdownPa8();
  });

  it('classifies every tenant database, and its control proves it can see anything at all', async () => {
    const result = await observe(TEST_DB.mainDb);
    assert.equal(result.control.detector_works, true);
    assert.equal(result.companies_total, 6);
    assert.equal(result.companies_live, 5);
    assert.equal(result.counts.healthy, 2);
    assert.equal(result.counts.half_built, 2);
    assert.equal(result.counts.orphan, 1);
    assert.equal(result.counts.missing_database, 1);
    assert.equal(result.counts.unreferenced, 1);
    assert.match(result.note, /No customer data was read/);
  });

  it('names the migration whose result is missing, not just that something is', async () => {
    const result = await observe(TEST_DB.mainDb);
    const half = result.observations.find((o) => o.db_name === 'pa8t_prov_half');
    assert.equal(half?.classification, 'half_built');
    assert.deepEqual(half?.missing_tables, ['company_settings', 'company_settings_history']);
    assert.equal(half?.missing_migration, '20260903000000-create-company-settings-tables');
  });

  it('sees a tenant born without the ingest columns, and the columns that are too narrow', async () => {
    const result = await observe(TEST_DB.mainDb);
    const narrow = result.observations.find((o) => o.db_name === 'pa8t_prov_narrow');
    assert.equal(narrow?.classification, 'half_built');
    assert.deepEqual(narrow?.missing_columns.sort(), ['call_history.mos', 'call_history.vm_target_extension']);
    assert.deepEqual(narrow?.narrow_columns.sort(), [
      'call_history.caller_id_number',
      'call_history.hangup_cause',
    ]);
    assert.equal(narrow?.missing_migration, '20260915000000-call-history-ingest-columns');
  });

  it('calls a deleted company database an orphan, not a half-built failure', async () => {
    const result = await observe(TEST_DB.mainDb);
    const orphan = result.observations.find((o) => o.db_name === 'pa8t_prov_orphan');
    assert.equal(orphan?.classification, 'orphan');
    assert.equal(orphan?.company_deleted, true);
    assert.ok((orphan?.table_count ?? 0) > 0, 'the orphan database has no tables, so it proves nothing');
  });

  it('calls a company with no database a missing database, and a database with no company unreferenced', async () => {
    const result = await observe(TEST_DB.mainDb);
    const noDb = result.observations.find((o) => o.classification === 'missing_database');
    assert.equal(noDb?.db_name, 'pa8t_prov_nodb');
    const stray = result.observations.find((o) => o.classification === 'unreferenced');
    assert.equal(stray?.db_name, 'pa8t_prov_stray');
    assert.equal(stray?.company_uuid, null);
  });

  it('CONTROL: a healthy database has nothing missing at all', async () => {
    const result = await observe(TEST_DB.mainDb);
    const healthy = result.observations.find((o) => o.db_name === 'pa8t_prov_ok1');
    assert.equal(healthy?.classification, 'healthy');
    assert.deepEqual(healthy?.missing_tables, []);
    assert.deepEqual(healthy?.missing_columns, []);
    assert.deepEqual(healthy?.narrow_columns, []);
    assert.equal(healthy?.missing_migration, null);
  });

  it('CONTROL: break a healthy database and it is reclassified', async () => {
    const conn = await (await import('./pa8-harness')).rootConnection();
    try {
      await conn.query('DROP TABLE `pa8t_prov_ok2`.contacts');
      const broken = (await observe(TEST_DB.mainDb)).observations.find((o) => o.db_name === 'pa8t_prov_ok2');
      assert.equal(broken?.classification, 'half_built');
      assert.deepEqual(broken?.missing_tables, ['contacts']);
      await conn.query('CREATE TABLE `pa8t_prov_ok2`.contacts (id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, uuid VARCHAR(64) NULL)');
      const fixed = (await observe(TEST_DB.mainDb)).observations.find((o) => o.db_name === 'pa8t_prov_ok2');
      assert.equal(fixed?.classification, 'healthy');
    } finally {
      await conn.end();
    }
  });

  it('a run is recorded, so drift over time is visible', async () => {
    const result = await runObserver(TEST_DB.mainDb);
    const run = await one<RowDataPacket>(control(), 'SELECT * FROM tenant_observation_run WHERE uuid = ?', [
      result.run_uuid,
    ]);
    assert.equal(Number(run?.['healthy']), 2);
    assert.equal(Number(run?.['half_built']), 2);
    assert.equal(Number(run?.['orphan']), 1);
    assert.equal(run?.['status'], 'complete');
    assert.ok(String(run?.['host']).length > 0, 'the run does not name the host it measured');

    const stored = await rows(control(), 'SELECT * FROM tenant_observation WHERE run_uuid = ?', [
      result.run_uuid,
    ]);
    assert.equal(stored.length, result.observations.length);
  });

  it('the failed sign-up list is exactly the half-built and missing databases', async () => {
    const res = await call<{ data: Record<string, unknown>[]; row_count: number; note: string }>(
      server,
      'GET',
      '/provisioning/failed-signups',
      { token: ops.token },
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.row_count, 3);
    for (const row of res.body.data) {
      assert.ok(['half_built', 'missing_database'].includes(String(row['classification'])));
      assert.ok(row['missing_migration'] !== null, 'a failed sign-up with no migration named');
    }
    assert.match(res.body.note, /no migrations ledger inside a tenant database/);
  });

  it('CONTROL: support_l1 can read the failed sign-up list and cannot run the observer', async () => {
    assert.equal((await call(server, 'GET', '/provisioning/failed-signups', { token: l1.token })).status, 200);
    assert.equal((await call(server, 'POST', '/provisioning/observe', { token: l1.token })).status, 403);
  });
});

describe('the provisioning state machine', () => {
  before(async () => {
    await resetPa8();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa8-sm-owner@example.com', roleKey: 'platform_owner' });
  });

  after(async () => {
    await server.stop();
    await dropTenants(['pa8t_sm_one', 'pa8t_sm_two']);
    clearSteps();
    await shutdownPa8();
  });

  it('a job records every step before it runs any of them', async () => {
    clearSteps();
    const uuid = await createJob({
      companyName: 'A synthetic sign-up',
      request: {},
      createdBy: null,
      mode: 'disabled',
    });
    const job = await readJob(uuid);
    assert.equal(job?.steps.length, STEP_ORDER.length);
    assert.deepEqual(
      job?.steps.map((s) => s.step_key),
      [...STEP_ORDER],
    );
    for (const step of job?.steps ?? []) assert.equal(step.status, 'pending');
  });

  it('the executor ships DISABLED and runs nothing at all', async () => {
    clearSteps();
    registerTestHandlers();
    const uuid = await createJob({
      companyName: 'Never provisioned',
      request: { db_name: 'pa8t_sm_never' },
      createdBy: null,
      mode: 'disabled',
    });
    const result = await runJob(uuid);
    assert.equal(result.disabled, true);
    assert.deepEqual(result.ran, []);
    assert.match(result.note, /default-api is untouched/);
    assert.equal(result.job.status, 'disabled');

    const schemas = await rows(
      main(),
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      ['pa8t_sm_never'],
    );
    assert.deepEqual(schemas, [], 'the disabled executor created a database');
  });

  it('a DDL step refuses to run in live mode, by name', async () => {
    clearSteps();
    registerTestHandlers();
    const uuid = await createJob({
      companyName: 'A live attempt',
      request: { db_name: 'pa8t_sm_live' },
      createdBy: null,
      mode: 'live',
    });
    const result = await runJob(uuid);
    assert.equal(result.disabled, false);
    assert.equal(result.stoppedAt, 'company_row');
    assert.match(result.job.error ?? '', /refuses to run in live mode/);
    assert.match(result.job.error ?? '', /default-api is unchanged/);
    assert.ok(new LiveModeRefused('x').message.includes('DDL'));
  });

  it('in test mode it builds a healthy tenant, and the observer agrees it is healthy', async () => {
    clearSteps();
    registerTestHandlers();
    const uuid = await createJob({
      companyName: 'Provisioned by the state machine',
      request: { db_name: 'pa8t_sm_one' },
      createdBy: null,
      mode: 'test',
    });
    const result = await runJob(uuid);
    assert.equal(result.stoppedAt, null, `stopped at ${result.stoppedAt}: ${result.job.error}`);
    assert.equal(result.job.status, 'complete');
    assert.equal(result.ran.length, STEP_ORDER.length);
    for (const step of result.job.steps) {
      assert.equal(step.status, 'complete');
      assert.ok((step.duration_ms ?? 0) >= 0);
    }

    const observed = (await observe(TEST_DB.mainDb)).observations.find((o) => o.db_name === 'pa8t_sm_one');
    assert.equal(observed?.classification, 'healthy', `missing: ${observed?.missing_tables.join(', ')}`);
  });

  it('a failing step stops the job there, records the reason, and keeps what came before', async () => {
    clearSteps();
    registerTestHandlers();
    let attempts = 0;
    registerStep({
      key: 'seeders',
      title: 'Run the seeders',
      touchesSchema: false,
      run: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('the seeder blew up, exactly as the live one does');
        return { done: true, attempts };
      },
    });

    const uuid = await createJob({
      companyName: 'A sign-up that fails part way',
      request: { db_name: 'pa8t_sm_two' },
      createdBy: null,
      mode: 'test',
    });
    const first = await runJob(uuid);
    assert.equal(first.stoppedAt, 'seeders');
    assert.equal(first.job.status, 'failed');
    assert.match(first.job.error ?? '', /seeder blew up/);

    const steps = first.job.steps;
    assert.equal(steps.find((s) => s.step_key === 'database_create')?.status, 'complete');
    assert.equal(steps.find((s) => s.step_key === 'seeders')?.status, 'failed');
    assert.match(steps.find((s) => s.step_key === 'seeders')?.error ?? '', /seeder blew up/);
    assert.equal(steps.find((s) => s.step_key === 'wallet')?.status, 'pending');
  });

  it('a retry resumes from the failed step and does not re-run what already succeeded', async () => {
    const job = await one<RowDataPacket>(
      control(),
      "SELECT uuid FROM provisioning_job WHERE company_name = 'A sign-up that fails part way'",
    );
    const uuid = String(job?.['uuid']);
    const before = await readJob(uuid);
    const createAttempts = before?.steps.find((s) => s.step_key === 'database_create')?.attempt ?? 0;

    const second = await runJob(uuid);
    assert.equal(second.stoppedAt, null, `still stopped at ${second.stoppedAt}`);
    assert.equal(second.job.status, 'complete');
    assert.equal(second.ran.includes('database_create'), false, 'a completed step was run again');
    assert.equal(second.ran[0], 'seeders', 'the retry did not resume from the failed step');

    const after = await readJob(uuid);
    assert.equal(
      after?.steps.find((s) => s.step_key === 'database_create')?.attempt,
      createAttempts,
      'the completed step was attempted again',
    );
    assert.equal(after?.steps.find((s) => s.step_key === 'seeders')?.attempt, 2);
  });

  it('a rollback undoes the completed steps in reverse, and says which had no compensator', async () => {
    const job = await one<RowDataPacket>(
      control(),
      "SELECT uuid FROM provisioning_job WHERE company_name = 'A sign-up that fails part way'",
    );
    const uuid = String(job?.['uuid']);
    const result = await rollbackJob(uuid);

    assert.equal(result.job.status, 'rolled_back');
    assert.deepEqual(result.compensated, ['database_create', 'company_row']);
    assert.ok(result.skipped.includes('seeders'), 'a step with no compensator was not reported');
    assert.match(result.note, /no compensator/);

    const schemas = await rows(
      main(),
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      ['pa8t_sm_two'],
    );
    assert.deepEqual(schemas, [], 'the rollback did not drop the database it created');
  });

  it('a step handler is idempotent: running the job twice makes one company, not two', async () => {
    clearSteps();
    registerTestHandlers();
    const uuid = await createJob({
      companyName: 'Run me twice',
      request: { db_name: 'pa8t_sm_one' },
      createdBy: null,
      mode: 'test',
    });
    await runJob(uuid);
    await exec(control(), "UPDATE provisioning_step SET status = 'pending' WHERE job_uuid = ?", [uuid]);
    await runJob(uuid);
    const companies = await rows(main(), 'SELECT uuid FROM companies WHERE name = ?', ['Run me twice']);
    assert.equal(companies.length, 1, 'a second run created a second company row');
  });

  it('the API exposes the steps and says default-api is not changed', async () => {
    const res = await call<{ data: { step_key: string }[]; note: string }>(
      server,
      'GET',
      '/provisioning/steps',
      { token: owner.token },
    );
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((s) => s.step_key), [...STEP_ORDER]);
    assert.match(res.body.note, /default-api is NOT changed/);
  });

  it('a job created through the API defaults to the disabled executor', async () => {
    const res = await call<{ data: { uuid: string; executor: string } }>(server, 'POST', '/provisioning/jobs', {
      token: owner.token,
      body: { company_name: 'From the API' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.executor, 'disabled');
  });
});
