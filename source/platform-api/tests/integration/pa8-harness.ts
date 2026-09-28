// Fixtures for lane PA-8. Everything in here is SYNTHETIC. No row was copied
// from 104.194.8.181, and nothing in this file connects to it.
//
// The shapes, the column types and the two collations are taken from the real
// schema, read with SHOW/SELECT on information_schema on 21 September 2026, so
// that the collation mismatch between usage_meter.company_uuid
// (utf8mb4_0900_ai_ci) and companies.uuid (utf8mb4_unicode_ci) is reproduced
// here and a join that forgets to name a collation actually fails.

import './pa8-env';

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { TEST_DB, control, exec, main, resetDatabases, rootConnection, shutdown } from './harness';
import { clearFeatureCache } from '../../src/modules/rollups/pa8-common';
import { closeTenantPool, resetPeak } from '../../src/modules/rollups/tenant-pool';

export const PA8_HOST = '134.119.214.215 ("215"), throwaway container pa-test-int on 127.0.0.1:33620';

/** The tables the real main database has that PA-1's harness does not create. */
export async function extendMainDatabase(): Promise<void> {
  const conn = await rootConnection();
  const db = TEST_DB.mainDb;
  try {
    // companies.uuid is utf8mb4_unicode_ci on 181. Reproduce that exactly.
    await conn.query(
      `ALTER TABLE \`${db}\`.companies
         MODIFY COLUMN uuid CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
         MODIFY COLUMN db_name VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
         ADD COLUMN plan_uuid VARCHAR(36) NULL,
         ADD COLUMN plan_status ENUM('ACTIVE','EXPIRED','INACTIVE') NULL,
         ADD COLUMN plan_expiration_date DATE NULL,
         ADD COLUMN city VARCHAR(35) NULL,
         ADD COLUMN state VARCHAR(35) NULL,
         ADD COLUMN country VARCHAR(35) NULL`,
    );

    // usage_meter, with the 0900_ai_ci collation the live table has.
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${db}\`.usage_meter (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        db_name VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
        call_history_id BIGINT NOT NULL,
        xml_cdr_uuid VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NULL,
        company_uuid VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NULL,
        plan_uuid VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NULL,
        start_stamp DATETIME NULL,
        direction VARCHAR(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NULL,
        destination VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NULL,
        iso2 VARCHAR(4) NULL,
        dest_type VARCHAR(10) NULL,
        klass VARCHAR(14) NOT NULL,
        billsec INT NOT NULL DEFAULT 0,
        billed_sec INT NOT NULL DEFAULT 0,
        minutes DECIMAL(10,2) NOT NULL DEFAULT 0,
        rate DECIMAL(10,4) NULL,
        covered_min DECIMAL(10,2) NOT NULL DEFAULT 0,
        would_charge DECIMAL(10,4) NULL,
        mode VARCHAR(8) NOT NULL DEFAULT 'report',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_call (db_name, call_history_id),
        KEY k_start (start_stamp)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    for (const table of ['users', 'sites', 'did_numbers']) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`${db}\`.\`${table}\` (
          id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          uuid CHAR(36) NOT NULL,
          company_uuid VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
          name VARCHAR(190) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${db}\`.providers (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        uuid VARCHAR(36) NOT NULL,
        name VARCHAR(100) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  } finally {
    await conn.end();
  }
  clearFeatureCache();
}

/** Lane PA-4 owns this table. Created only by the tests that want it present. */
export async function createAttributionTable(): Promise<void> {
  const conn = await rootConnection();
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${TEST_DB.mainDb}\`.call_carrier_attribution (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        db_name VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
        call_history_id BIGINT NOT NULL,
        xml_cdr_uuid VARCHAR(36) NULL,
        provider_uuid VARCHAR(36) NULL,
        carrier_host VARCHAR(100) NULL,
        carrier_label VARCHAR(40) NULL,
        resolution VARCHAR(12) NOT NULL DEFAULT 'unmapped',
        direction VARCHAR(10) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_attribution (db_name, call_history_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  } finally {
    await conn.end();
  }
  clearFeatureCache();
}

export async function dropTable(table: string): Promise<void> {
  const conn = await rootConnection();
  try {
    await conn.query(`DROP TABLE IF EXISTS \`${TEST_DB.mainDb}\`.\`${table}\``);
  } finally {
    await conn.end();
  }
  clearFeatureCache();
}

export interface TenantSpec {
  name: string;
  /** Leave tables out to make a half-built database. */
  omitTables?: string[];
  /** Leave call_history columns out, or make them narrow. */
  omitColumns?: string[];
  narrowColumns?: string[];
  /** Do not create the schema at all. */
  noDatabase?: boolean;
  deleted?: boolean;
  planStatus?: 'ACTIVE' | 'EXPIRED' | 'INACTIVE';
  credits?: number;
  createdAt?: Date;
}

export interface SyntheticTenant {
  companyUuid: string;
  dbName: string;
  name: string;
}

const CORE_TABLES = [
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
];

const CALL_HISTORY_EXTRA: Record<string, string> = {
  sentiment: 'VARCHAR(15) NULL',
  ai_session_id: 'VARCHAR(100) NULL',
  ai_agent_id: 'VARCHAR(100) NULL',
  vm_target_extension: 'VARCHAR(16) NULL',
  mos: 'DECIMAL(3,2) NULL',
  quality_percentage: 'DECIMAL(5,2) NULL',
  jitter_ms: 'DECIMAL(8,2) NULL',
  packet_loss_pct: 'DECIMAL(5,2) NULL',
  rtp_packets: 'INT UNSIGNED NULL',
};

/** Builds one synthetic tenant: a companies row and, usually, its database. */
export async function makeTenant(spec: TenantSpec): Promise<SyntheticTenant> {
  const companyUuid = randomUUID();
  const dbName = spec.name;
  await exec(
    main(),
    `INSERT INTO companies (uuid, name, db_name, credits, plan_status, created_at, deleted_at)
     VALUES (?,?,?,?,?,?,?)`,
    [
      companyUuid,
      `Synthetic ${dbName}`,
      dbName,
      spec.credits ?? 100,
      spec.planStatus ?? 'ACTIVE',
      spec.createdAt ?? new Date(Date.now() - 365 * 86_400_000),
      spec.deleted === true ? new Date() : null,
    ],
  );

  if (spec.noDatabase === true) return { companyUuid, dbName, name: `Synthetic ${dbName}` };

  const omitTables = new Set(spec.omitTables ?? []);
  const omitColumns = new Set(spec.omitColumns ?? []);
  const narrow = new Set(spec.narrowColumns ?? []);

  const conn = await rootConnection();
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4`);
    if (!omitTables.has('call_history')) {
      const extras = Object.entries(CALL_HISTORY_EXTRA)
        .filter(([name]) => !omitColumns.has(name))
        .map(([name, ddl]) => `${name} ${ddl}`)
        .join(',\n          ');
      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`${dbName}\`.call_history (
          id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          uuid VARCHAR(64) NULL,
          start_stamp DATETIME NULL,
          direction VARCHAR(10) NULL,
          caller_id_number VARCHAR(${narrow.has('caller_id_number') ? 16 : 100}) NULL,
          display_caller_number VARCHAR(${narrow.has('display_caller_number') ? 16 : 100}) NULL,
          destination_number VARCHAR(100) NULL,
          billsec INT NULL,
          duration INT NULL,
          hangup_cause VARCHAR(${narrow.has('hangup_cause') ? 20 : 30}) NULL,
          status VARCHAR(20) NULL,
          bridge_uuid VARCHAR(64) NULL${extras.length > 0 ? ',\n          ' + extras : ''},
          KEY k_start (start_stamp)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    }
    for (const table of CORE_TABLES) {
      if (omitTables.has(table)) continue;
      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`${dbName}\`.\`${table}\` (
          id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          uuid VARCHAR(64) NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    }
  } finally {
    await conn.end();
  }
  return { companyUuid, dbName, name: `Synthetic ${dbName}` };
}

export interface SyntheticCall {
  startStamp: Date;
  direction?: string;
  destination?: string;
  billsec?: number;
  hangupCause?: string;
  mos?: number | null;
  uuid?: string;
}

/** Writes calls into a tenant call_history. Returns the ids written. */
export async function addTenantCalls(
  dbName: string,
  calls: readonly SyntheticCall[],
): Promise<number[]> {
  const conn = await rootConnection();
  const ids: number[] = [];
  try {
    for (const call of calls) {
      const [result] = await conn.query(
        `INSERT INTO \`${dbName}\`.call_history
           (uuid, start_stamp, direction, caller_id_number, destination_number, billsec,
            duration, hangup_cause, status, mos)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          call.uuid ?? randomUUID(),
          call.startStamp,
          call.direction ?? 'Outbound',
          '15550001111',
          call.destination ?? '15550002222',
          call.billsec ?? 60,
          call.billsec ?? 60,
          call.hangupCause ?? 'NORMAL_CLEARING',
          (call.billsec ?? 60) > 0 ? 'ANSWERED' : 'NO ANSWER',
          call.mos ?? null,
        ],
      );
      ids.push(Number((result as { insertId: number }).insertId));
    }
  } finally {
    await conn.end();
  }
  return ids;
}

export interface MeterRow {
  dbName: string;
  companyUuid: string;
  callHistoryId: number;
  startStamp: Date;
  direction?: string;
  destination?: string;
  klass?: string;
  billsec?: number;
  minutes?: number;
  wouldCharge?: number;
  xmlCdrUuid?: string;
}

export async function addMeterRows(rows: readonly MeterRow[]): Promise<void> {
  for (const r of rows) {
    await exec(
      main(),
      `INSERT INTO usage_meter (db_name, call_history_id, xml_cdr_uuid, company_uuid, start_stamp,
         direction, destination, klass, billsec, billed_sec, minutes, rate, covered_min,
         would_charge, mode)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'report')`,
      [
        r.dbName,
        r.callHistoryId,
        r.xmlCdrUuid ?? randomUUID(),
        r.companyUuid,
        r.startStamp,
        r.direction ?? 'Outbound',
        r.destination ?? '15550002222',
        r.klass ?? 'DOMESTIC',
        r.billsec ?? 60,
        r.billsec ?? 60,
        r.minutes ?? 1,
        0.01,
        0,
        r.wouldCharge ?? 0.01,
      ],
    );
  }
}

/** Drops every schema a test made, so the container does not fill up. */
export async function dropTenants(names: readonly string[]): Promise<void> {
  const conn = await rootConnection();
  try {
    for (const name of names) await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
  } finally {
    await conn.end();
  }
}

/** Every schema left over from an earlier PA-8 run. */
export async function listPa8Schemas(): Promise<string[]> {
  const conn = await rootConnection();
  try {
    const [found] = await conn.query<(RowDataPacket & { SCHEMA_NAME: string })[]>(
      "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME LIKE 'pa8t%'",
    );
    return found.map((r) => r.SCHEMA_NAME);
  } finally {
    await conn.end();
  }
}

/** A full reset: PA-1's schemas, the extra main tables, and no leftover tenants. */
export async function resetPa8(): Promise<void> {
  await dropTenants(await listPa8Schemas());
  await resetDatabases();
  await extendMainDatabase();
  resetPeak();
}

export async function shutdownPa8(): Promise<void> {
  await closeTenantPool();
  await shutdown();
}

export { TEST_DB, control, exec, main, rootConnection };
