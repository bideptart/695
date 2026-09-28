// W4.3 — collect, roll up, serve. The pack's proof, with its control.
//
// Measured on 134.119.214.215 ("215"), against the throwaway container
// pa-test-int on 127.0.0.1:33620. Never 104.194.8.181.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  addMeterRows,
  addTenantCalls,
  control,
  createAttributionTable,
  dropTable,
  dropTenants,
  exec,
  main,
  makeTenant,
  resetPa8,
  shutdownPa8,
  type SyntheticTenant,
} from './pa8-harness';
import { collect, resetWatermarks, setKillSwitch } from '../../src/modules/rollups/collector';
import {
  carrierQuality,
  companiesByState,
  ledgerAvailability,
  platformSummary,
  usageFacts,
} from '../../src/modules/rollups/facts';
import { one, rows, scalar } from '../../src/db/query';
import { clearFeatureCache } from '../../src/modules/rollups/pa8-common';

const DAY = '2026-09-15';
const OTHER_DAY = '2026-09-16';

function at(day: string, hour: number, minute = 0): Date {
  return new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`);
}

/** The three named tenants, and their calls, written out so a person can add them up. */
const HAND_COUNT = {
  alpha: { billsecs: [60, 120, 0, 30, 90], answered: 4, calls: 5, seconds: 300 },
  bravo: { billsecs: [60, 60, 60], answered: 3, calls: 3, seconds: 180 },
  charlie: { billsecs: [30, 30], answered: 2, calls: 2, seconds: 60 },
};
const HAND_MINUTES = (300 + 180 + 60) / 60; // 9.00
const HAND_CALLS = 5 + 3 + 2; // 10
const HAND_ANSWERED = 4 + 3 + 2; // 9

let alpha: SyntheticTenant;
let bravo: SyntheticTenant;
let charlie: SyntheticTenant;
let delta: SyntheticTenant;
const madeSchemas: string[] = [];

describe('W4.3 cross-tenant reporting', () => {
  before(async () => {
    await resetPa8();
    alpha = await makeTenant({ name: 'pa8t_alpha' });
    bravo = await makeTenant({ name: 'pa8t_bravo' });
    charlie = await makeTenant({ name: 'pa8t_charlie' });
    delta = await makeTenant({ name: 'pa8t_delta' });
    madeSchemas.push('pa8t_alpha', 'pa8t_bravo', 'pa8t_charlie', 'pa8t_delta');

    for (const [tenant, spec] of [
      [alpha, HAND_COUNT.alpha],
      [bravo, HAND_COUNT.bravo],
      [charlie, HAND_COUNT.charlie],
    ] as const) {
      const ids = await addTenantCalls(
        tenant.dbName,
        spec.billsecs.map((billsec, i) => ({
          startStamp: at(DAY, 9, i),
          billsec,
          hangupCause: billsec > 0 ? 'NORMAL_CLEARING' : 'NO_ANSWER',
        })),
      );
      // The same calls, priced, in the main database.
      await addMeterRows(
        ids.map((id, i) => ({
          dbName: tenant.dbName,
          companyUuid: tenant.companyUuid,
          callHistoryId: id,
          startStamp: at(DAY, 9, i),
          billsec: spec.billsecs[i] as number,
          minutes: (spec.billsecs[i] as number) / 60,
          klass: 'DOMESTIC',
          wouldCharge: 0.01,
        })),
      );
    }

    // Delta is the control company: four one-minute calls on the same day.
    const deltaIds = await addTenantCalls(
      delta.dbName,
      [0, 1, 2, 3].map((i) => ({ startStamp: at(DAY, 11, i), billsec: 60 })),
    );
    await addMeterRows(
      deltaIds.map((id, i) => ({
        dbName: delta.dbName,
        companyUuid: delta.companyUuid,
        callHistoryId: id,
        startStamp: at(DAY, 11, i),
        billsec: 60,
        minutes: 1,
        klass: 'DOMESTIC',
      })),
    );
  });

  after(async () => {
    await dropTenants(madeSchemas);
    await shutdownPa8();
  });

  it('collects without failing a single tenant', async () => {
    const result = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    assert.equal(result.status, 'complete');
    assert.equal(result.tenantsTotal, 4);
    assert.equal(result.tenantsDone, 4);
    assert.equal(result.tenantsFailed, 0);
    assert.ok(result.rowsWritten > 0);
  });

  it('PROOF: total companies on the dashboard equals a hand count of the companies table', async () => {
    const byHand = Number(await scalar<number>(main(), 'SELECT COUNT(*) AS c FROM companies'));
    const dashboard = await companiesByState();
    assert.equal(dashboard.total, byHand);
    assert.equal(dashboard.total, 4);
    assert.equal(dashboard.source, 'mycountrymobile_db.companies');
  });

  it('PROOF: minutes for one named day equal the same day summed by hand over three tenants', async () => {
    const facts = await usageFacts({
      dayFrom: DAY,
      dayTo: DAY,
      source: 'tenant_call_history',
      limit: 500,
    });
    const three = facts.filter((f) =>
      [alpha.companyUuid, bravo.companyUuid, charlie.companyUuid].includes(f.company_uuid),
    );
    const minutes = three.reduce((sum, f) => sum + Number(f.minutes), 0);
    const calls = three.reduce((sum, f) => sum + Number(f.calls), 0);
    const answered = three.reduce((sum, f) => sum + Number(f.answered), 0);

    assert.equal(minutes, HAND_MINUTES, `rolled up ${minutes} minutes, hand sum is ${HAND_MINUTES}`);
    assert.equal(calls, HAND_CALLS);
    assert.equal(answered, HAND_ANSWERED);
    assert.equal(calls - answered, 1, 'exactly one of the ten calls never connected');
  });

  it('CONTROL: excluding a suspended company moves both figures in the expected direction', async () => {
    const includedFacts = await usageFacts({ dayFrom: DAY, dayTo: DAY, source: 'tenant_call_history', limit: 500 });
    const includedMinutes = includedFacts.reduce((sum, f) => sum + Number(f.minutes), 0);
    const includedCompanies = await companiesByState();

    await exec(
      main(),
      "UPDATE companies SET service_status = 'SUSPENDED', service_status_at = NOW() WHERE uuid = ?",
      [delta.companyUuid],
    );

    const result = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true, excludeSuspended: true });
    assert.equal(result.tenantsTotal, 3, 'the suspended company was still visited');

    const excludedFacts = await usageFacts({ dayFrom: DAY, dayTo: DAY, source: 'tenant_call_history', limit: 500 });
    const excludedMinutes = excludedFacts.reduce((sum, f) => sum + Number(f.minutes), 0);
    const excludedCompanies = await companiesByState();

    assert.equal(includedMinutes, HAND_MINUTES + 4, 'the delta company contributed four minutes');
    assert.equal(excludedMinutes, HAND_MINUTES, 'excluding it did not remove exactly its four minutes');
    assert.ok(excludedMinutes < includedMinutes, 'minutes did not fall');

    assert.equal(includedCompanies.states['SUSPENDED'], undefined);
    assert.equal(excludedCompanies.states['SUSPENDED'], 1);
    assert.equal(
      Number(excludedCompanies.states['ACTIVE'] ?? 0),
      Number(includedCompanies.states['ACTIVE'] ?? 0) - 1,
      'the active company count did not fall by one',
    );
  });

  it('CONTROL on the control: putting the company back restores both figures', async () => {
    await exec(main(), "UPDATE companies SET service_status = 'ACTIVE' WHERE uuid = ?", [delta.companyUuid]);
    await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    const facts = await usageFacts({ dayFrom: DAY, dayTo: DAY, source: 'tenant_call_history', limit: 500 });
    assert.equal(facts.reduce((sum, f) => sum + Number(f.minutes), 0), HAND_MINUTES + 4);
    assert.equal(Number((await companiesByState()).states['ACTIVE'] ?? 0), 4);
  });

  it('prefers the main-database ledger: the meter figures come from usage_meter, not a tenant read', async () => {
    const fromMeter = await usageFacts({ dayFrom: DAY, dayTo: DAY, source: 'usage_meter', limit: 500 });
    assert.ok(fromMeter.length > 0);
    for (const row of fromMeter) {
      assert.equal(row.source, 'usage_meter');
      assert.notEqual(row.klass, '', 'the meter knows the destination class and the tenant does not');
    }
    const meterMinutes = fromMeter.reduce((sum, f) => sum + Number(f.minutes), 0);
    assert.equal(meterMinutes, HAND_MINUTES + 4);
  });

  it('the join between the meter and companies survives the two different collations', async () => {
    // The mismatch is real: 0900_ai_ci on usage_meter, unicode_ci on companies.
    const meterCollation = await one<RowDataPacket>(
      main(),
      `SELECT COLLATION_NAME AS c FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usage_meter' AND COLUMN_NAME = 'company_uuid'`,
    );
    const companyCollation = await one<RowDataPacket>(
      main(),
      `SELECT COLLATION_NAME AS c FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'uuid'`,
    );
    assert.notEqual(meterCollation?.['c'], companyCollation?.['c'], 'the fixture no longer reproduces the mismatch');

    await assert.rejects(
      () => rows(main(), 'SELECT 1 FROM usage_meter m JOIN companies c ON m.company_uuid = c.uuid LIMIT 1'),
      /[Ii]llegal mix of collations/,
      'a join without a named collation should fail, and did not',
    );
    const named = await rows(
      main(),
      `SELECT 1 AS ok FROM usage_meter m JOIN companies c
         ON m.company_uuid COLLATE utf8mb4_unicode_ci = c.uuid COLLATE utf8mb4_unicode_ci LIMIT 1`,
    );
    assert.equal(named.length, 1);
  });

  it('a platform summary row exists for the day and names its sources', async () => {
    const summary = await platformSummary(DAY, DAY);
    assert.equal(summary.length, 1);
    const row = summary[0] as NonNullable<(typeof summary)[0]>;
    assert.equal(Number(row.companies_total), 4);
    assert.equal(Number(row.calls), HAND_CALLS + 4);
    assert.match(row.source, /usage_meter/);
  });

  it('reports revenue and cost as ABSENT, not as zero, while the ledgers do not exist', async () => {
    clearFeatureCache();
    const availability = await ledgerAvailability();
    assert.equal(availability.revenue.available, false);
    assert.equal(availability.cost.available, false);
    assert.match(availability.revenue.reason ?? '', /PA-4 and PA-7/);

    const summary = await platformSummary(DAY, DAY);
    assert.equal((summary[0] as { revenue_micros: number | null }).revenue_micros, null);
    assert.equal((summary[0] as { cost_micros: number | null }).cost_micros, null);
  });

  it('CONTROL: once a revenue ledger exists, the same code reports it as available', async () => {
    const conn = await (await import('./harness')).rootConnection();
    try {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`${process.env['PA_TEST_MAIN_DB']}\`.wallet_transaction (
          id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          company_uuid VARCHAR(36) NOT NULL,
          kind VARCHAR(16) NOT NULL,
          amount_micros BIGINT NOT NULL,
          currency CHAR(3) NOT NULL DEFAULT 'USD',
          idempotency_key VARCHAR(64) NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_idem (idempotency_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } finally {
      await conn.end();
    }
    clearFeatureCache();
    await exec(
      main(),
      `INSERT INTO wallet_transaction (company_uuid, kind, amount_micros, idempotency_key, created_at)
       VALUES (?, 'usage_debit', -2500000, ?, ?)`,
      [alpha.companyUuid, `usage:${randomUUID()}`, at(DAY, 9)],
    );

    const availability = await ledgerAvailability();
    assert.equal(availability.revenue.available, true);
    assert.equal(availability.revenue.source, 'wallet_transaction');

    await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    const summary = await platformSummary(DAY, DAY);
    assert.equal(Number((summary[0] as { revenue_micros: number }).revenue_micros), 2_500_000);

    await dropTable('wallet_transaction');
    clearFeatureCache();
  });

  it('carrier quality is empty and says why while the attribution table is missing', async () => {
    clearFeatureCache();
    assert.deepEqual(await carrierQuality(DAY, DAY), []);
  });

  it('CONTROL: with attribution present, ASR and ACD are derived and MOS stays absent', async () => {
    await createAttributionTable();
    const meterRows = await rows<RowDataPacket>(
      main(),
      'SELECT db_name, call_history_id, billsec FROM usage_meter WHERE db_name = ?',
      [alpha.dbName],
    );
    for (const row of meterRows) {
      await exec(
        main(),
        `INSERT INTO call_carrier_attribution (db_name, call_history_id, provider_uuid, carrier_label,
           resolution, direction) VALUES (?,?,?,?, 'provider', 'Outbound')`,
        [row['db_name'], row['call_history_id'], 'prov-1', 'carrier one'],
      );
    }
    clearFeatureCache();
    await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });

    const quality = await carrierQuality(DAY, DAY);
    assert.equal(quality.length, 1);
    const row = quality[0] as NonNullable<(typeof quality)[0]>;
    assert.equal(Number(row.attempts), HAND_COUNT.alpha.calls);
    assert.equal(Number(row.answered), HAND_COUNT.alpha.answered);
    assert.equal(Number(row.asr_pct), 80);
    assert.equal(Number(row.acd_seconds), 75); // 300 seconds over 4 answered calls
    assert.equal(row.mos, null, 'MOS was invented where no measurement exists');
    assert.equal(row.mos_source, null);
    assert.equal(row.pdd_ms, null, 'PDD was invented where no measurement exists');
  });

  it('CONTROL: where a real MOS measurement exists, it is reported and its source is named', async () => {
    await exec(
      main(),
      `UPDATE \`${alpha.dbName}\`.call_history SET mos = 4.20 WHERE billsec > 0`,
    ).catch(async () => {
      const conn = await (await import('./harness')).rootConnection();
      await conn.query(`UPDATE \`${alpha.dbName}\`.call_history SET mos = 4.20 WHERE billsec > 0`);
      await conn.end();
    });
    await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    const quality = await carrierQuality(DAY, DAY);
    const row = quality[0] as NonNullable<(typeof quality)[0]>;
    assert.equal(Number(row.mos), 4.2);
    assert.equal(row.mos_source, 'tenant call_history.mos');
    assert.equal(Number(row.mos_samples), HAND_COUNT.alpha.answered);
  });

  it('is incremental: a second run over the same day reads nothing new', async () => {
    await resetWatermarks();
    await collect({ dayFrom: DAY, dayTo: DAY });
    const second = await collect({ dayFrom: DAY, dayTo: DAY });
    const steps = await rows<RowDataPacket>(
      control(),
      "SELECT SUM(rows_read) AS total FROM rollup_tenant_step WHERE run_uuid = ?",
      [second.runUuid],
    );
    assert.equal(Number(steps[0]?.['total'] ?? 0), 0, 'the watermark did not hold on the second run');
  });

  it('a new call after the watermark is picked up, which proves the watermark is not just stuck', async () => {
    const ids = await addTenantCalls(alpha.dbName, [{ startStamp: at(DAY, 20), billsec: 60 }]);
    assert.equal(ids.length, 1);
    const run = await collect({ dayFrom: DAY, dayTo: DAY });
    const steps = await rows<RowDataPacket>(
      control(),
      'SELECT SUM(rows_read) AS total FROM rollup_tenant_step WHERE run_uuid = ?',
      [run.runUuid],
    );
    assert.equal(Number(steps[0]?.['total'] ?? 0), 1);
  });

  it('the kill switch stops the collector before its next tenant', async () => {
    await setKillSwitch(true, null);
    const result = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    assert.equal(result.status, 'stopped');
    assert.equal(result.tenantsDone, 0);
    assert.ok(result.tenantsSkipped > 0);
    await setKillSwitch(false, null);
    const after = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    assert.equal(after.status, 'complete');
  });

  it('a tenant whose database vanished fails that tenant and not the run', async () => {
    await dropTenants(['pa8t_delta']);
    const result = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    assert.equal(result.status, 'complete');
    assert.equal(result.tenantsFailed, 1);
    assert.equal(result.tenantsDone, 3);
    const failed = await one<RowDataPacket>(
      control(),
      "SELECT db_name, error FROM rollup_tenant_step WHERE run_uuid = ? AND status = 'failed'",
      [result.runUuid],
    );
    assert.equal(failed?.['db_name'], 'pa8t_delta');
    assert.ok(String(failed?.['error']).length > 0, 'the failure was recorded without a reason');
  });

  it('a day with nothing in it produces no rows, and says so rather than inventing a zero row', async () => {
    const facts = await usageFacts({ dayFrom: OTHER_DAY, dayTo: OTHER_DAY, limit: 100 });
    assert.deepEqual(facts, []);
    assert.deepEqual(await platformSummary(OTHER_DAY, OTHER_DAY), []);
  });
});
