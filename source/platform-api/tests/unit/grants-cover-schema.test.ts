// Audit defect D-PA1-1: the hand-written grants script named 13 tables. After
// the four-lane merge there are 74 in mcm_control, and 61 had no grant line —
// including `invoice`, every `fact_daily_*`, every `fraud_*` and
// `company_service_hold`. A database administrator following the handover would
// have created a service user that could not read or write most of what this
// service owns.
//
// The file is generated now. This is the test that fails when a migration adds
// a table the file does not name.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  APPEND_ONLY_TABLES,
  buildGrants,
  tablesFromMigrations,
} from '../../scripts/gen-grants';

const FILE = join(__dirname, '..', '..', 'scripts', 'mysql-audit-grants.sql');
const sql = readFileSync(FILE, 'utf8');

/** Every mcm_control table the file grants anything on. */
function grantedTables(): Set<string> {
  const out = new Set<string>();
  for (const match of sql.matchAll(/ON mcm_control\.([A-Za-z0-9_]+)\s/g)) {
    const name = match[1];
    if (name !== undefined) out.add(name);
  }
  return out;
}

describe('the grants script covers every table the migrations create', () => {
  const tables = tablesFromMigrations();
  const granted = grantedTables();

  it('the reader finds tables at all, which is the control on the tests below', () => {
    assert.ok(tables.length > 70, `only ${String(tables.length)} tables were read from the migrations`);
    assert.ok(granted.size > 70, `only ${String(granted.size)} tables are granted in the file`);
    // The 13 the hand-written version had, as a floor: they must still be there.
    for (const original of ['admin_user', 'admin_session', 'admin_action_audit', 'schema_migrations']) {
      assert.ok(granted.has(original), `${original} lost its grant`);
    }
  });

  it('every table a migration creates has a grant line', () => {
    const missing = tables.filter((t) => !granted.has(t)).sort();
    assert.deepEqual(
      missing,
      [],
      `${String(missing.length)} table(s) have no grant. Run: npm run grants`,
    );
  });

  it('every granted table is one a migration creates', () => {
    const extra = [...granted].filter((t) => !tables.includes(t)).sort();
    assert.deepEqual(extra, [], `the file grants on tables that do not exist. Run: npm run grants`);
  });

  it('names the tables the four lanes added, which is what was missing', () => {
    for (const table of [
      'invoice',
      'invoice_line',
      'ledger_entry',
      'credit_note',
      'dunning_state',
      'rate_card_version',
      'plan_version',
      'subscription',
      'fact_daily_company_usage',
      'fact_daily_company_revenue',
      'fraud_alert',
      'dsr_request',
      'legal_hold',
      'company_service_hold',
    ]) {
      assert.ok(granted.has(table), `${table} has no grant line`);
    }
  });

  it('the append-only tables get SELECT and INSERT and nothing else', () => {
    for (const table of APPEND_ONLY_TABLES) {
      assert.ok(
        sql.includes(`GRANT SELECT, INSERT ON mcm_control.${table}`),
        `${table} is not granted append-only`,
      );
      assert.ok(
        sql.includes(`REVOKE UPDATE, DELETE ON mcm_control.${table}`),
        `${table} does not have UPDATE and DELETE revoked`,
      );
      assert.ok(
        !sql.includes(`GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.${table} `),
        `${table} is ALSO granted read-write, which cancels the point of it`,
      );
    }
    // The control: a table that is not append-only IS granted read-write.
    assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice '));
  });

  it('the checked-in file is what the generator produces', () => {
    assert.equal(
      sql,
      buildGrants(),
      'scripts/mysql-audit-grants.sql is stale or hand-edited. Run: npm run grants',
    );
  });

  it('grants nothing but SELECT on the existing database, bar the three contract 3.5 columns', () => {
    assert.ok(sql.includes('GRANT SELECT ON mycountrymobile_db.* '));
    assert.ok(
      sql.includes('GRANT UPDATE (service_status, service_status_reason, service_status_at)'),
      'the service cannot write the one column contract 3.5 gives it',
    );
    const otherWrites = [...sql.matchAll(/GRANT [^\n]*(INSERT|DELETE)[^\n]*ON mycountrymobile_db/g)];
    assert.deepEqual(
      otherWrites.map((m) => m[0]),
      [],
      'the service is granted a write on the existing database beyond contract 3.5',
    );
  });
});
