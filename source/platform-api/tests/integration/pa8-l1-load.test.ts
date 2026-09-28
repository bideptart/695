// Pack scenario L1 — reporting fan-out across 83 tenant databases.
//
// "tenantDb() opens a new connection pool on every call. This is the single
// most likely way to take the phone system down, because the API and the switch
// share one box."
//
// So: 83 synthetic tenant schemas, one full collection, and a sampler watching
// the server's own process list while it runs. The pass condition is that the
// number of connections this collector holds never goes over the stated ceiling.
//
// Measured on 134.119.214.215 ("215"), container pa-test-int on 127.0.0.1:33620.
// Nothing here touches 104.194.8.181.

import assert from 'node:assert/strict';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  addTenantCalls,
  dropTenants,
  makeTenant,
  resetPa8,
  rootConnection,
  shutdownPa8,
} from './pa8-harness';
import { collect } from '../../src/modules/rollups/collector';
import { connectionCeiling, peakInFlight, resetPeak } from '../../src/modules/rollups/tenant-pool';

const TENANT_COUNT = 83;
const DAY = '2026-09-15';
const CALLS_PER_TENANT = 12;
const BENCHMARKS = join(__dirname, '..', '..', 'BENCHMARKS-PA8.md');
const HOST = '134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620';

const names = Array.from({ length: TENANT_COUNT }, (_unused, i) => `pa8t_l1_${String(i).padStart(3, '0')}`);

interface Sample {
  at: number;
  collectorConnections: number;
  totalConnections: number;
}

describe('L1: a full collection over 83 tenant databases', () => {
  before(async () => {
    await resetPa8();
    for (const name of names) {
      const tenant = await makeTenant({
        name,
        omitTables: [
          'call_forwarding_template',
          'contacts',
          'ivrfiles',
          'ivrs',
          'user_template',
          'ring_groups',
          'ai_receptionists',
          'ai_chat_agents_new',
          'ai_knowledge_bases',
          'ai_knowledge_chunks',
          'ai_agent_integrations',
          'company_settings',
          'company_settings_history',
        ],
      });
      await addTenantCalls(
        tenant.dbName,
        Array.from({ length: CALLS_PER_TENANT }, (_unused, i) => ({
          startStamp: new Date(`${DAY}T09:${String(i).padStart(2, '0')}:00.000Z`),
          billsec: 60,
        })),
      );
    }
  });

  after(async () => {
    await dropTenants(names);
    await shutdownPa8();
  });

  it(`built ${TENANT_COUNT} synthetic tenant schemas`, async () => {
    const conn = await rootConnection();
    try {
      const [found] = await conn.query<(RowDataPacket & { n: number })[]>(
        "SELECT COUNT(*) AS n FROM information_schema.SCHEMATA WHERE SCHEMA_NAME LIKE 'pa8t\\_l1\\_%'",
      );
      assert.equal(Number(found[0]?.n ?? 0), TENANT_COUNT);
    } finally {
      await conn.end();
    }
  });

  it('never exceeds the connection ceiling, and finishes every tenant', async () => {
    const ceiling = connectionCeiling();
    assert.equal(ceiling, 2, 'the default ceiling is meant to be 2');

    resetPeak();
    const samples: Sample[] = [];
    const watcher = await rootConnection();
    let watching = true;

    const sampler = (async (): Promise<void> => {
      while (watching) {
        try {
          const [found] = await watcher.query<(RowDataPacket & { total: number; ours: number })[]>(
            `SELECT COUNT(*) AS total,
                    SUM(CASE WHEN ID IN (
                      SELECT PROCESSLIST_ID FROM performance_schema.session_connect_attrs
                       WHERE ATTR_NAME = 'program_name'
                         AND ATTR_VALUE = 'platform-api-rollup-collector'
                    ) THEN 1 ELSE 0 END) AS ours
               FROM information_schema.PROCESSLIST`,
          );
          samples.push({
            at: Date.now(),
            collectorConnections: Number(found[0]?.ours ?? 0),
            totalConnections: Number(found[0]?.total ?? 0),
          });
        } catch {
          // performance_schema may be off; the in-process peak still holds.
        }
        await new Promise((r) => setTimeout(r, 15));
      }
    })();

    const startedAt = Date.now();
    const result = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    const durationMs = Date.now() - startedAt;

    watching = false;
    await sampler;
    await watcher.end();

    assert.equal(result.status, 'complete');
    assert.equal(result.tenantsTotal, TENANT_COUNT);
    assert.equal(result.tenantsDone, TENANT_COUNT, `${result.tenantsFailed} tenants failed`);
    assert.equal(result.tenantsFailed, 0);

    const measuredPeak = samples.reduce((max, s) => Math.max(max, s.collectorConnections), 0);
    const inProcessPeak = peakInFlight();
    const peakTotal = samples.reduce((max, s) => Math.max(max, s.totalConnections), 0);

    assert.ok(
      inProcessPeak <= ceiling,
      `the collector held ${inProcessPeak} tenant connections at once, ceiling is ${ceiling}`,
    );
    assert.ok(
      measuredPeak <= ceiling,
      `the server saw ${measuredPeak} collector connections at once, ceiling is ${ceiling}`,
    );
    assert.ok(samples.length > 5, `only ${samples.length} samples taken; the measurement proves little`);
    assert.ok(
      measuredPeak >= 1,
      'the sampler never saw a single collector connection, so it was not measuring anything',
    );

    const perTenantMs = durationMs / TENANT_COUNT;
    const body = [
      '# BENCHMARKS-PA8',
      '',
      `Measured on **${HOST}**, ${new Date().toISOString()}.`,
      '',
      'Nothing in this measurement touched 104.194.8.181. Every tenant schema and every',
      'call row is synthetic.',
      '',
      '## L1 — reporting fan-out across 83 tenant databases',
      '',
      '| Figure | Value |',
      '|---|---|',
      `| Tenant databases | ${TENANT_COUNT} |`,
      `| Calls per tenant | ${CALLS_PER_TENANT} |`,
      `| Tenants completed | ${result.tenantsDone} |`,
      `| Tenants failed | ${result.tenantsFailed} |`,
      `| **Connection ceiling** | **${ceiling}** |`,
      `| **Peak collector connections, measured on the server** | **${measuredPeak}** |`,
      `| Peak collector connections, counted in process | ${inProcessPeak} |`,
      `| Peak total connections on the server during the run | ${peakTotal} |`,
      `| Samples taken | ${samples.length} |`,
      `| Whole collection | ${durationMs} ms |`,
      `| Per tenant | ${perTenantMs.toFixed(1)} ms |`,
      `| Fact rows written | ${result.rowsWritten} |`,
      `| Back-off events | ${result.backoffEvents} |`,
      '',
      '**Pass condition (pack L1):** a full cross-tenant report runs with no rise in',
      'MySQL connection count beyond a stated ceiling. The stated ceiling is',
      `${ceiling}. The peak measured on the server was ${measuredPeak}.`,
      '',
      '**The control that makes this meaningful:** the sampler saw at least one',
      'collector connection while the run was in progress, so a peak of',
      `${measuredPeak} is a measurement and not an empty query.`,
      '',
      '**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,',
      'the data is synthetic and small, and no call was being set up at the time. It',
      'says the collector holds the ceiling. It does not say what the collector does',
      'to call setup time on the live box.',
      '',
    ].join('\n');

    if (existsSync(BENCHMARKS)) appendFileSync(BENCHMARKS, `\n${body}`);
    else writeFileSync(BENCHMARKS, body);
  });

  it('a lower ceiling is obeyed too, which proves the ceiling is the thing doing the work', async () => {
    // Re-open the pool at a ceiling of 1 and prove the peak follows it down.
    await shutdownPa8();
    process.env['ROLLUP_TENANT_CONNECTIONS'] = '1';
    resetPeak();
    const result = await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
    assert.equal(result.status, 'complete');
    assert.equal(connectionCeiling(), 1);
    assert.ok(peakInFlight() <= 1, `held ${peakInFlight()} connections with a ceiling of 1`);
    delete process.env['ROLLUP_TENANT_CONNECTIONS'];
    await shutdownPa8();
  });
});
