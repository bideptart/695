#!/usr/bin/env node
// Emits scripts/mysql-audit-grants.sql from the migration set, so the grants
// cannot fall behind the schema. Run: npm run grants
//
// Audit defect D-PA1-1: the hand-written version named 13 tables. After the
// four-lane merge there are 74, and 61 had no grant line — including `invoice`,
// every `fact_daily_*`, every `fraud_*`, and `company_service_hold`. A database
// administrator following the handover would have created a service user that
// could not read or write most of what this service owns.
//
// APPEND-ONLY TABLES get SELECT and INSERT and nothing else. That is contract
// 3.4 for the audit log, and the same reasoning for the two other tables that
// are a record of what happened rather than a record of what is.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadMigrations } from '../src/db/migrator';

/**
 * Tables the service may read and append to, and never update or delete.
 * `admin_action_audit` is contract 3.4. The other two are the same kind of
 * thing: a log, not a state.
 */
export const APPEND_ONLY_TABLES: readonly string[] = Object.freeze([
  'admin_action_audit',
  'recording_access_log',
  'ledger_entry',
]);

/** Created by the runner itself, not by any migration. */
const RUNNER_TABLES = ['schema_migrations'];

const CREATE_TABLE = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?([A-Za-z0-9_]+)[`"]?/gi;

/** Every table the control-schema migrations create, in the order they appear. */
export function tablesFromMigrations(): string[] {
  const found = new Set<string>(RUNNER_TABLES);
  for (const migration of loadMigrations('control')) {
    const body = readFileSync(migration.path, 'utf8');
    const up = body.slice(body.indexOf('-- migrate:up'), body.indexOf('-- migrate:down'));
    for (const match of up.matchAll(CREATE_TABLE)) {
      const name = match[1];
      if (name !== undefined) found.add(name);
    }
  }
  return [...found].sort();
}

export function buildGrants(): string {
  const tables = tablesFromMigrations();
  const writable = tables.filter((t) => !APPEND_ONLY_TABLES.includes(t));
  const appendOnly = tables.filter((t) => APPEND_ONLY_TABLES.includes(t));
  const width = Math.max(...tables.map((t) => t.length));
  const pad = (name: string): string => name.padEnd(width);

  return `-- GENERATED FILE - do not hand-edit. Run: npm run grants
-- Source: scripts/gen-grants.ts reading the migrations in migrations/.
--
-- NOT RUN BY THE MIGRATION RUNNER. A database administrator runs this by hand,
-- and HANDOVER.md's deploy order says when.
--
-- Why: admin_action_audit is append-only (contract 3.4). The hash chain makes
-- an edit detectable; these grants make it impossible for the service's own
-- user. Replace the placeholders before running.
--
--   SET @svc_user = 'platform_api';
--   SET @svc_host = '10.0.0.%';
--   SET @svc_pass = '<put the real password here, do not commit it>';
--
-- Tables: ${String(tables.length)} in mcm_control (${String(writable.length)} read-write, ${String(appendOnly.length)} append-only).
-- A test fails if a migration adds a table this file does not name.

CREATE USER IF NOT EXISTS 'platform_api'@'%' IDENTIFIED BY 'REPLACE_ME';

-- ---------------------------------------------------------------- read-write
-- Everything this service owns, except the append-only tables below.
${writable.map((t) => `GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.${pad(t)} TO 'platform_api'@'%';`).join('\n')}

-- -------------------------------------------------------------- append-only
-- Read and append. No UPDATE, no DELETE, ever. The REVOKE is belt and braces:
-- it also strips the right from a user who was granted it before.
${appendOnly
  .map(
    (t) =>
      `GRANT SELECT, INSERT ON mcm_control.${pad(t)} TO 'platform_api'@'%';\n` +
      `REVOKE UPDATE, DELETE ON mcm_control.${pad(t)} FROM 'platform_api'@'%';`,
  )
  .join('\n')}

-- ------------------------------------------------------- the existing database
-- Read, plus the three service_status columns from contract 3.5. This service
-- writes nothing else in mycountrymobile_db.
GRANT SELECT ON mycountrymobile_db.* TO 'platform_api'@'%';
GRANT UPDATE (service_status, service_status_reason, service_status_at)
  ON mycountrymobile_db.companies TO 'platform_api'@'%';

-- The tenant databases. The collector reads them one at a time and never writes.
-- Name each one, or grant on a pattern your DBA is comfortable with:
--   GRANT SELECT ON \`mcm\\_%\`.* TO 'platform_api'@'%';

FLUSH PRIVILEGES;

-- Proving it worked, with a control:
--   SHOW GRANTS FOR 'platform_api'@'%';
--   -- attack:  UPDATE mcm_control.admin_action_audit SET reason='x' WHERE id=1;  -> must fail
--   -- control: INSERT INTO mcm_control.admin_action_audit (...) VALUES (...);    -> must succeed
--   -- attack:  DELETE FROM mcm_control.ledger_entry WHERE id=1;                  -> must fail
--   -- control: SELECT COUNT(*) FROM mcm_control.invoice;                         -> must succeed
`;
}

if (require.main === module) {
  const out = join(__dirname, '..', 'scripts', 'mysql-audit-grants.sql');
  writeFileSync(out, buildGrants());
  process.stdout.write(`${out}\n`);
}
