// Lane PA-4's tables, read from lane PA-4's repository.
//
// usage_cost, call_carrier_attribution, company_billing_mode and
// wallet_transaction belong to the metering lane. This lane READS them and
// must never define them, or the two definitions drift and the first anybody
// knows is a column that is not there.
//
// So the fixture loads PA-4's own .up.sql files. When that repository is not
// on the machine, it falls back to the copy beside this file and says so, and
// tests/integration/pa6-margin.test.ts fails if the copy has drifted from the
// original whenever the original IS present.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Connection } from 'mysql2/promise';

export const DEFAULT_METERING_SCHEMA_DIR = '/home/ucaas/UCAAS/mcm-repos/metering/schema';
export const COPY_PATH = join(__dirname, 'pa6-pa4-schema-copy.sql');

/** The PA-4 migrations this lane reads from. 002 alters usage_meter and is not needed here. */
export const PA4_FILES = ['001-call-carrier-attribution.up.sql', '003-usage-cost.up.sql', '004-charging.up.sql'];

export function meteringSchemaDir(): string {
  return (process.env['PA6_METERING_SCHEMA_DIR'] ?? DEFAULT_METERING_SCHEMA_DIR).trim();
}

export function meteringSchemaPresent(): boolean {
  const dir = meteringSchemaDir();
  return PA4_FILES.every((file) => existsSync(join(dir, file)));
}

/** PA-4's own SQL, concatenated, from its repository. */
export function readFromMeteringRepo(): string {
  const dir = meteringSchemaDir();
  return PA4_FILES.map((file) => readFileSync(join(dir, file), 'utf8')).join('\n');
}

export function readCopy(): string {
  return readFileSync(COPY_PATH, 'utf8');
}

export interface Pa4SchemaSource {
  sql: string;
  from: 'metering-repo' | 'local-copy';
  note: string;
}

export function pa4Schema(): Pa4SchemaSource {
  if (meteringSchemaPresent()) {
    return {
      sql: readFromMeteringRepo(),
      from: 'metering-repo',
      note: `Read from lane PA-4's own files in ${meteringSchemaDir()}.`,
    };
  }
  return {
    sql: readCopy(),
    from: 'local-copy',
    note: `Lane PA-4's repository is not at ${meteringSchemaDir()}, so the copy in tests/fixtures was used. Set PA6_METERING_SCHEMA_DIR to the real one.`,
  };
}

/** Everything except comments, whitespace and the statement separators. */
export function normaliseSql(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

export function statements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function createPa4Fixtures(conn: Connection, database: string): Promise<Pa4SchemaSource> {
  const source = pa4Schema();
  await conn.query(`USE \`${database}\``);
  for (const sql of statements(source.sql)) await conn.query(sql);
  return source;
}
