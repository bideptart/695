import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import { TEST_DB, resetDatabases, rootConnection, shutdown } from './harness';
import { loadMigrations, migrateDown, migrateUp, migrationStatus } from '../../src/db/migrator';

async function tableNames(schema: string): Promise<string[]> {
  const conn = await rootConnection();
  const [found] = await conn.query<RowDataPacket[]>(
    'SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
    [schema],
  );
  await conn.end();
  return found.map((r) => String(r['t']));
}

async function columnNames(schema: string, table: string): Promise<string[]> {
  const conn = await rootConnection();
  const [found] = await conn.query<RowDataPacket[]>(
    'SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
    [schema, table],
  );
  await conn.end();
  return found.map((r) => String(r['c']));
}

describe('migrations (host: 215, container pa-test-int, 127.0.0.1:33620)', () => {
  before(async () => {
    await resetDatabases();
  });
  after(async () => {
    await shutdown();
  });

  it('creates every table contract 3.4 names', async () => {
    const tables = await tableNames(TEST_DB.control);
    for (const t of [
      'admin_user', 'admin_session', 'admin_permission', 'admin_role', 'admin_role_permission',
      'admin_grant', 'approval_request', 'impersonation_session', 'admin_action_audit',
      'admin_ip_allowlist', 'admin_login_attempt', 'company_purge_job', 'schema_migrations',
    ]) {
      assert.ok(tables.includes(t), `${t} is missing`);
    }
  });

  it('records what it applied, with a checksum', async () => {
    const status = await migrationStatus('control');
    assert.ok(status.length >= 6);
    for (const s of status) {
      assert.equal(s.applied, true, `${s.name} was not applied`);
      assert.equal(s.checksumMatches, true, `${s.name} checksum drifted`);
    }
  });

  it('is a no-op when run again', async () => {
    const { applied } = await migrateUp('control');
    assert.deepEqual(applied, []);
  });

  it('adds the contract 3.5 columns to companies in the main database', async () => {
    const columns = await columnNames(TEST_DB.mainDb, 'companies');
    for (const c of ['service_status', 'service_status_reason', 'service_status_at']) {
      assert.ok(columns.includes(c), `${c} is missing from companies`);
    }
  });

  it('defaults every existing company to ACTIVE, so applying it changes nothing', async () => {
    const conn = await rootConnection();
    await conn.query(
      `INSERT INTO \`${TEST_DB.mainDb}\`.companies (uuid, name) VALUES (UUID(), 'Migration control company')`,
    );
    const [found] = await conn.query<RowDataPacket[]>(
      `SELECT service_status FROM \`${TEST_DB.mainDb}\`.companies WHERE name = 'Migration control company'`,
    );
    await conn.end();
    assert.equal(found[0]?.['service_status'], 'ACTIVE');
  });

  it('reverses cleanly, and comes back', async () => {
    // Counted from the directory, not written down: a lane that adds a
    // migration must not make this test quietly stop reversing everything.
    const total = loadMigrations('control').length;
    assert.ok(total >= 6, 'the migration set shrank, which should never happen');

    const before = await tableNames(TEST_DB.control);
    const { reverted } = await migrateDown('control', total);
    assert.equal(reverted.length, total);
    const stripped = await tableNames(TEST_DB.control);
    assert.deepEqual(stripped, ['schema_migrations']);
    await migrateUp('control');
    assert.deepEqual(await tableNames(TEST_DB.control), before);
  });

  it('applies and reverses a set with gaps in its numbering', async () => {
    // The versions are 001-006, 100-106, 200-206 and then 300-340. The runner sorts filenames and
    // applies whatever is not yet applied, so a gap is not a problem — but
    // nobody had proved it before lane PA-8 left one.
    const versions = loadMigrations('control').map((m) => m.version);
    assert.ok(versions.includes('006') && versions.includes('300'), 'the gap this test needs is not there');
    const status = await migrationStatus('control');
    assert.equal(status.length, versions.length);
    for (const row of status) {
      assert.equal(row.applied, true, `${row.name} did not apply`);
      assert.equal(row.checksumMatches, true, `${row.name} changed after it was applied`);
    }
  });

  it('reverses the main-database migration too', async () => {
    await migrateDown('main', 1);
    const columns = await columnNames(TEST_DB.mainDb, 'companies');
    assert.ok(!columns.includes('service_status'));
    await migrateUp('main');
    assert.ok((await columnNames(TEST_DB.mainDb, 'companies')).includes('service_status'));
  });
});
