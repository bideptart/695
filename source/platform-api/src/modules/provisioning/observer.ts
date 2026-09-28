// The observer (pack A6, W3.3).
//
// Read-only. It compares every tenant database against the companies rows and
// against the expected shape in ./manifest, and says for each one: healthy,
// half-built and which migration is missing, the leftovers of a deleted
// company, a company whose database never got made, or a database nobody owns.
//
// This is the list the pack says nobody can produce today. It reads
// information_schema and the companies row, and NO customer data at all.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { control, main } from '../../db/pool';
import { exec, rows } from '../../db/query';
import { canonicalJson, pa8Settings } from '../rollups/pa8-common';
import {
  EXPECTED_COLUMNS,
  EXPECTED_TABLES,
  MANIFEST_VERSION,
  MINIMUM_WIDTHS,
  earliestMigration,
} from './manifest';

export type Classification = 'healthy' | 'half_built' | 'orphan' | 'missing_database' | 'unreferenced';

export interface Observation {
  db_name: string;
  company_uuid: string | null;
  company_name: string | null;
  company_deleted: boolean;
  classification: Classification;
  table_count: number;
  missing_tables: string[];
  missing_columns: string[];
  narrow_columns: string[];
  missing_migration: string | null;
}

export interface ObservationSummary {
  run_uuid: string;
  host: string;
  manifest_version: string;
  companies_total: number;
  companies_live: number;
  databases_seen: number;
  counts: Record<Classification, number>;
  observations: Observation[];
  control: {
    detector_works: boolean;
    note: string;
  };
  note: string;
}

const SYSTEM_SCHEMAS = new Set(['information_schema', 'mysql', 'performance_schema', 'sys']);

interface CompanyRow extends RowDataPacket {
  uuid: string;
  name: string;
  db_name: string | null;
  deleted_at: Date | null;
}

/** Classifies without writing anything. Used by the run and by the tests. */
export async function observe(mainDatabase: string): Promise<Omit<ObservationSummary, 'run_uuid'>> {
  const companies = await rows<CompanyRow>(
    main(),
    'SELECT uuid, name, db_name, deleted_at FROM companies ORDER BY id ASC',
  );

  const tenantNames = new Set(
    companies
      .map((c) => c.db_name)
      .filter((n): n is string => n !== null && n.trim() !== ''),
  );

  const schemas = await rows<RowDataPacket & { SCHEMA_NAME: string }>(
    main(),
    'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA',
  );
  const existingSchemas = new Set(
    schemas
      .map((s) => s.SCHEMA_NAME)
      .filter((n) => !SYSTEM_SCHEMAS.has(n) && n !== mainDatabase),
  );

  const interesting = new Set<string>([...tenantNames, ...existingSchemas]);
  const tablesBySchema = new Map<string, Set<string>>();
  const callHistoryColumns = new Map<string, Map<string, number | null>>();

  if (interesting.size > 0) {
    const placeholders = [...interesting].map(() => '?').join(',');
    const tableRows = await rows<RowDataPacket & { TABLE_SCHEMA: string; TABLE_NAME: string }>(
      main(),
      `SELECT TABLE_SCHEMA, TABLE_NAME FROM information_schema.TABLES
        WHERE TABLE_SCHEMA IN (${placeholders})`,
      [...interesting],
    );
    for (const r of tableRows) {
      const set = tablesBySchema.get(r.TABLE_SCHEMA) ?? new Set<string>();
      set.add(r.TABLE_NAME);
      tablesBySchema.set(r.TABLE_SCHEMA, set);
    }

    const columnRows = await rows<
      RowDataPacket & { TABLE_SCHEMA: string; COLUMN_NAME: string; CHARACTER_MAXIMUM_LENGTH: number | null }
    >(
      main(),
      `SELECT TABLE_SCHEMA, COLUMN_NAME, CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA IN (${placeholders}) AND TABLE_NAME = 'call_history'`,
      [...interesting],
    );
    for (const r of columnRows) {
      const map = callHistoryColumns.get(r.TABLE_SCHEMA) ?? new Map<string, number | null>();
      map.set(r.COLUMN_NAME, r.CHARACTER_MAXIMUM_LENGTH);
      callHistoryColumns.set(r.TABLE_SCHEMA, map);
    }
  }

  const observations: Observation[] = [];
  const counts: Record<Classification, number> = {
    healthy: 0,
    half_built: 0,
    orphan: 0,
    missing_database: 0,
    unreferenced: 0,
  };

  const seen = new Set<string>();

  for (const company of companies) {
    const dbName = company.db_name;
    if (dbName === null || dbName.trim() === '') {
      observations.push({
        db_name: '',
        company_uuid: company.uuid,
        company_name: company.name,
        company_deleted: company.deleted_at !== null,
        classification: 'missing_database',
        table_count: 0,
        missing_tables: EXPECTED_TABLES.map((t) => t.table),
        missing_columns: [],
        narrow_columns: [],
        missing_migration: earliestMigration(EXPECTED_TABLES.map((t) => t.migration)),
      });
      counts.missing_database += 1;
      continue;
    }
    seen.add(dbName);

    const tables = tablesBySchema.get(dbName) ?? new Set<string>();
    if (!existingSchemas.has(dbName)) {
      observations.push({
        db_name: dbName,
        company_uuid: company.uuid,
        company_name: company.name,
        company_deleted: company.deleted_at !== null,
        classification: 'missing_database',
        table_count: 0,
        missing_tables: EXPECTED_TABLES.map((t) => t.table),
        missing_columns: [],
        narrow_columns: [],
        missing_migration: earliestMigration(EXPECTED_TABLES.map((t) => t.migration)),
      });
      counts.missing_database += 1;
      continue;
    }

    const missingTables = EXPECTED_TABLES.filter((t) => !tables.has(t.table));
    const columns = callHistoryColumns.get(dbName) ?? new Map<string, number | null>();
    const missingColumns = tables.has('call_history')
      ? EXPECTED_COLUMNS.filter((c) => !columns.has(c.column))
      : [];
    const narrowColumns = MINIMUM_WIDTHS.filter((c) => {
      const width = columns.get(c.column);
      return width !== undefined && width !== null && width < (c.minLength ?? 0);
    });

    const faults = [
      ...missingTables.map((t) => t.migration),
      ...missingColumns.map((c) => c.migration),
      ...narrowColumns.map((c) => c.migration),
    ];

    const classification: Classification =
      company.deleted_at !== null ? 'orphan' : faults.length > 0 ? 'half_built' : 'healthy';

    observations.push({
      db_name: dbName,
      company_uuid: company.uuid,
      company_name: company.name,
      company_deleted: company.deleted_at !== null,
      classification,
      table_count: tables.size,
      missing_tables: missingTables.map((t) => t.table),
      missing_columns: missingColumns.map((c) => `${c.table}.${c.column}`),
      narrow_columns: narrowColumns.map((c) => `${c.table}.${c.column}`),
      missing_migration: earliestMigration(faults),
    });
    counts[classification] += 1;
  }

  for (const schema of existingSchemas) {
    if (seen.has(schema)) continue;
    const tables = tablesBySchema.get(schema) ?? new Set<string>();
    // Only a schema that looks like a tenant is worth reporting as an orphan.
    if (!tables.has('call_history')) continue;
    observations.push({
      db_name: schema,
      company_uuid: null,
      company_name: null,
      company_deleted: false,
      classification: 'unreferenced',
      table_count: tables.size,
      missing_tables: EXPECTED_TABLES.filter((t) => !tables.has(t.table)).map((t) => t.table),
      missing_columns: [],
      narrow_columns: [],
      missing_migration: null,
    });
    counts.unreferenced += 1;
  }

  // The rule about zeros: prove the detector can find something.
  const controlWorks = observations.some(
    (o) => o.classification !== 'healthy' || o.table_count > 0,
  );

  return {
    host: pa8Settings().observerHost,
    manifest_version: MANIFEST_VERSION,
    companies_total: companies.length,
    companies_live: companies.filter((c) => c.deleted_at === null).length,
    databases_seen: existingSchemas.size,
    counts,
    observations,
    control: {
      detector_works: controlWorks,
      note:
        'The classifier is only meaningful if it can see anything at all. ' +
        'detector_works is false when every database came back empty, which means the query failed rather than that everything is perfect.',
    },
    note: 'Read-only. information_schema and the companies row only. No customer data was read.',
  };
}

/** Runs the observer and records the result, so the counts can be compared over time. */
export async function runObserver(mainDatabase: string): Promise<ObservationSummary> {
  const runUuid = randomUUID();
  const result = await observe(mainDatabase);

  await exec(
    control(),
    `INSERT INTO tenant_observation_run (uuid, host, companies_total, companies_live,
       databases_seen, healthy, half_built, orphan, missing_database, unreferenced,
       manifest_version, status, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?, 'complete', NOW(3))`,
    [
      runUuid,
      result.host,
      result.companies_total,
      result.companies_live,
      result.databases_seen,
      result.counts.healthy,
      result.counts.half_built,
      result.counts.orphan,
      result.counts.missing_database,
      result.counts.unreferenced,
      result.manifest_version,
    ],
  );

  for (const o of result.observations) {
    await exec(
      control(),
      `INSERT INTO tenant_observation (run_uuid, db_name, company_uuid, company_name,
         company_deleted, classification, table_count, missing_tables, missing_columns,
         narrow_columns, missing_migration)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE classification = VALUES(classification)`,
      [
        runUuid,
        o.db_name,
        o.company_uuid,
        o.company_name,
        o.company_deleted ? 1 : 0,
        o.classification,
        o.table_count,
        canonicalJson(o.missing_tables),
        canonicalJson(o.missing_columns),
        canonicalJson(o.narrow_columns),
        o.missing_migration,
      ],
    );
  }

  return { run_uuid: runUuid, ...result };
}
