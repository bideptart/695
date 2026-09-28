// PA-7 migrations. Two questions the build plan asks directly: does the runner
// cope with a gap in the numbering (006 to 200), and is every one of these
// reversible.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import type { RowDataPacket } from 'mysql2/promise';
import { after, before, describe, it } from 'node:test';
import { resetForPa7, rootConnection, shutdown, TEST_DB } from './pa7-support';
import {
  loadMigrations,
  migrateDown,
  migrateUp,
  migrationStatus,
} from '../../src/db/migrator';

const PA7_VERSIONS = ['200', '201', '202', '203', '204', '205', '206'];

before(async () => {
  await resetForPa7();
});

after(async () => {
  await shutdown();
});

describe('the migration runner copes with a gap in the numbering', () => {
  it('applies 200 to 206 although the numbering has gaps', async () => {
    const versions = loadMigrations('control').map((m) => m.version);
    assert.ok(versions.includes('006'), 'the control: the lane before this one is there');
    // Was "nothing fills the gap". Lane PA-6 has landed 100-106, so the gap the
    // runner has to cope with is now 007-099 and 107-199. It still has one.
    assert.ok(!versions.includes('007'), 'the numbering is still not consecutive');
    assert.ok(!versions.includes('150'), 'and 107-199 are still empty');
    for (const v of PA7_VERSIONS) assert.ok(versions.includes(v), `${v} is loaded`);

    const status = await migrationStatus('control');
    for (const v of PA7_VERSIONS) {
      const found = status.find((s) => s.version === v);
      assert.equal(found?.applied, true, `${v} is applied`);
      assert.equal(found?.checksumMatches, true, `${v} has not drifted since it ran`);
    }
  });

  // Was "leaves room for lane PA-6 to land 100 to 199 later". It has landed, and
  // so have PA-8's 3xx and the integration round's 4xx. The point still holds:
  // the ledger records versions, not positions. Counted from the directory, so
  // the next lane to add a migration does not have to edit this test.
  it('ran every other lane’s migrations in their place without disturbing 200 to 206', async () => {
    const onDisk = loadMigrations('control').map((m) => m.version);
    const applied = (await migrationStatus('control')).filter((s) => s.applied).map((s) => s.version);
    assert.deepEqual(
      applied,
      onDisk,
      'the ledger records versions, not positions, so a later file simply runs',
    );
    // The control: the numbering really does have gaps, so "in their place"
    // means something.
    assert.ok(onDisk.includes('006') && onDisk.includes('100'), 'PA-1 and PA-6 are both there');
    assert.ok(onDisk.includes('300'), 'PA-8 is there too');
    assert.ok(!onDisk.includes('007') && !onDisk.includes('150'), 'and the gaps are still gaps');
    const at006 = onDisk.indexOf('006');
    const at200 = onDisk.indexOf('200');
    assert.ok(at200 > at006, 'a gap must not reorder the files');
  });
});

describe('every PA-7 migration reverses', () => {
  it('goes down and up again and ends in the same place', async () => {
    // migrateDown walks backwards from the newest, so reaching PA-7's files
    // means reverting everything numbered above them too. Counted, not written
    // down, so a lane that adds a migration does not silently stop this test
    // from reaching 200.
    const above = loadMigrations('control').filter((m) => Number(m.version) >= 200).length;
    const down = await migrateDown('control', above);
    assert.equal(down.reverted.length, above);
    for (const v of PA7_VERSIONS) {
      assert.ok(
        down.reverted.some((name) => name.startsWith(v)),
        `${v} was not reverted`,
      );
    }

    const conn = await rootConnection();
    try {
      const [tables] = await conn.query<RowDataPacket[]>(
        `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?`,
        [TEST_DB.control],
      );
      const names = tables.map((t) => String(t['TABLE_NAME']));
      for (const gone of ['invoice', 'invoice_line', 'ledger_entry', 'credit_note', 'dunning_state']) {
        assert.ok(!names.includes(gone), `${gone} was dropped by the down migration`);
      }
      assert.ok(names.includes('admin_user'), 'the control: lane PA-1 is untouched');
      assert.ok(names.includes('rate_card_version'), 'the control: lane PA-6 is untouched');

      const [triggers] = await conn.query<RowDataPacket[]>(
        `SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?`,
        [TEST_DB.control],
      );
      const names2 = triggers.map((t) => String(t['TRIGGER_NAME']));
      // Was "no trigger is left at all". Lane PA-6's immutability triggers now
      // live in the same schema, so this names PA-7's seven and leaves PA-6's
      // standing as the control that the query is finding triggers at all.
      assert.deepEqual(
        names2.filter((n) => n.startsWith('trg_invoice') || n.startsWith('trg_ledger_entry')),
        [],
        'the invoice guard triggers went with their tables',
      );
      assert.ok(
        names2.some((n) => n.startsWith('trg_rcv_') || n.startsWith('trg_pv_')),
        'the control: PA-6’s triggers are still there, so the query does find triggers',
      );
    } finally {
      await conn.end();
    }

    const up = await migrateUp('control');
    assert.equal(up.applied.length, above);

    const status = await migrationStatus('control');
    for (const v of PA7_VERSIONS) {
      assert.equal(status.find((s) => s.version === v)?.applied, true);
    }
  });
});

describe('the runner keeps a trigger body whole', () => {
  it('splits a DELIMITER section into whole statements, not on its inner semicolons', () => {
    const guard = loadMigrations('control').find((m) => m.version === '206');
    assert.ok(guard !== undefined);
    assert.equal(guard.up.length, 7, 'seven triggers, seven statements');
    for (const statement of guard.up) {
      assert.match(statement, /^CREATE TRIGGER/);
      assert.match(statement, /END$/, 'each one kept its whole body');
    }
  });

  it('the control: a file without DELIMITER still splits on semicolons', () => {
    const identity = loadMigrations('control').find((m) => m.version === '001');
    assert.ok(identity !== undefined);
    assert.ok(identity.up.length > 1, 'the earlier migrations are unaffected');
    assert.ok(identity.up.every((s) => !s.includes('DELIMITER')));
  });
});
