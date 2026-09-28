// Gathering the data the support console shows, and the data the three
// diagnostics reason over.
//
// Almost all of it comes from the main database and the fact tables. The only
// tenant read is the bounded one in ./tenant-peek, for the last N calls and the
// shape of the company database.

import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control, main } from '../../db/pool';
import { one, rows, scalar } from '../../db/query';
import { EXPECTED_TABLE_NAMES } from '../provisioning/manifest';
import { collate, tableExists, toMicros } from '../rollups/pa8-common';
import type {
  DiagnosticCall,
  DiagnosticCharge,
  DiagnosticCompany,
  DiagnosticDatabase,
  DiagnosticInput,
} from './diagnostics';
import { lastCalls, tenantShape } from './tenant-peek';

export interface CompanyRecord extends RowDataPacket {
  uuid: string;
  name: string;
  db_name: string | null;
  website_uuid: string | null;
  credits: string | null;
  plan_uuid: string | null;
  plan_status: string | null;
  plan_expiration_date: Date | null;
  created_at: Date | null;
  deleted_at: Date | null;
  service_status: string | null;
  service_status_reason: string | null;
}

/** The service_status columns are contract 3.5 and may not be applied yet. */
export async function findCompanyRecord(uuid: string): Promise<CompanyRecord | null> {
  const withState = await one<CompanyRecord>(
    main(),
    `SELECT uuid, name, db_name, website_uuid, credits, plan_uuid, plan_status,
            plan_expiration_date, created_at, deleted_at, service_status, service_status_reason
       FROM companies WHERE uuid = ?`,
    [uuid],
  ).catch(() => null);
  if (withState !== null) return withState;
  return one<CompanyRecord>(
    main(),
    `SELECT uuid, name, db_name, website_uuid, credits, plan_uuid, plan_status,
            plan_expiration_date, created_at, deleted_at,
            NULL AS service_status, NULL AS service_status_reason
       FROM companies WHERE uuid = ?`,
    [uuid],
  );
}

async function countIn(table: string, column: string, value: string): Promise<number | null> {
  if (!(await tableExists(config().db.mainDatabase, table))) return null;
  try {
    const n = await scalar<number>(
      main(),
      `SELECT COUNT(*) AS c FROM \`${table}\` WHERE ${collate(`\`${column}\``)} = ${collate('?')}`,
      [value],
    );
    return Number(n ?? 0);
  } catch {
    return null;
  }
}

export interface Company360 {
  company: {
    uuid: string;
    name: string;
    created_at: Date | null;
    deleted: boolean;
    service_status: string;
    service_status_known: boolean;
    service_status_reason: string | null;
    plan_uuid: string | null;
    plan_status: string | null;
    plan_expires_on: Date | null;
    organisation_uuid: string | null;
  };
  wallet: { credits: number | null; credits_micros: number | null; source: string };
  counts: {
    numbers: number | null;
    people: number | null;
    sites: number | null;
    sources: Record<string, string>;
  };
  database: DiagnosticDatabase & { db_name: string | null };
  recent_calls: { data: DiagnosticCall[]; readable: boolean; source: string; note: string | null };
  open_alerts: { rule_key: string; severity: string; title: string; status: string }[];
  spend_cap: RowDataPacket | null;
  dunning: { available: boolean; reason: string | null; data: unknown };
  /** Lane PA-7's books: what this customer owes and where the ladder has them. */
  billing: {
    available: boolean;
    reason: string | null;
    open_invoices: RowDataPacket[];
    open_invoice_count: number;
    amount_due_micros: number;
    dunning_state: RowDataPacket[];
  };
  /** Lane PA-6's frozen plan version, which is what the customer was sold. */
  subscription: { available: boolean; reason: string | null; data: RowDataPacket | null };
  /** Why this customer is not ACTIVE, one row per reason. */
  service_holds: { available: boolean; reason: string | null; data: RowDataPacket[] };
  usage_last_7_days: RowDataPacket[];
  data_as_of: string;
  sources: string[];
}

export async function companyDatabaseShape(dbName: string | null): Promise<DiagnosticDatabase> {
  if (dbName === null || dbName.trim() === '') {
    return {
      exists: false,
      readable: true,
      tableCount: 0,
      missingTables: [...EXPECTED_TABLE_NAMES],
      note: 'The company row has no db_name at all.',
    };
  }
  const shape = await tenantShape(dbName);
  if (!shape.readable) {
    return { exists: false, readable: false, tableCount: 0, missingTables: [], note: shape.note };
  }
  const present = new Set(shape.data.tables);
  const missing = EXPECTED_TABLE_NAMES.filter((t) => !present.has(t));
  return {
    exists: shape.data.table_count > 0,
    readable: true,
    tableCount: shape.data.table_count,
    missingTables: missing,
    note: shape.note,
  };
}

export async function company360(uuid: string, callLimit: number): Promise<Company360 | null> {
  const company = await findCompanyRecord(uuid);
  if (company === null) return null;

  const database = await companyDatabaseShape(company.db_name);
  const calls = await lastCalls(company.db_name ?? '', callLimit).catch(() => ({
    found: false,
    readable: false,
    data: [],
    source: 'tenant call_history',
    note: 'tenant read refused',
  }));

  const alerts = await rows<RowDataPacket>(
    control(),
    `SELECT rule_key, severity, title, status FROM fraud_alert
      WHERE company_uuid = ? AND status <> 'resolved' ORDER BY last_seen_at DESC LIMIT 20`,
    [uuid],
  );
  const cap = await one<RowDataPacket>(control(), 'SELECT * FROM company_spend_cap WHERE company_uuid = ?', [uuid]);

  const usage = await rows<RowDataPacket>(
    control(),
    `SELECT day, service, direction, klass, calls, answered, failed, minutes,
            would_charge_micros, source
       FROM fact_daily_company_usage
      WHERE company_uuid = ? AND day >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
      ORDER BY day DESC LIMIT 200`,
    [uuid],
  );

  const controlDb = config().db.controlDatabase;
  // These three live in mcm_control, not in the main database. Reading them
  // from the main one was why this panel always said "no dunning table exists".
  const hasDunning = await tableExists(controlDb, 'dunning_state');
  const hasInvoices = await tableExists(controlDb, 'invoice');
  const hasSubscriptions = await tableExists(controlDb, 'subscription');
  const hasHolds = await tableExists(controlDb, 'company_service_hold');

  const dunningRows = hasDunning
    ? await rows<RowDataPacket>(
        control(),
        `SELECT uuid, invoice_uuid, current_step, status, paused_until, pause_reason, last_action_at
           FROM dunning_state WHERE company_uuid = ? ORDER BY id DESC LIMIT 20`,
        [uuid],
      ).catch(() => [])
    : [];

  const openInvoices = hasInvoices
    ? await rows<RowDataPacket>(
        control(),
        `SELECT uuid, invoice_number, status, currency, total_micros, amount_due_micros,
                issued_at, due_at
           FROM invoice
          WHERE company_uuid = ? AND status IN ('issued','partially_paid')
          ORDER BY due_at ASC LIMIT 50`,
        [uuid],
      ).catch(() => [])
    : [];
  const amountDue = openInvoices.reduce((a, r) => a + Number(r['amount_due_micros'] ?? 0), 0);

  const subscription = hasSubscriptions
    ? await one<RowDataPacket>(
        control(),
        `SELECT s.uuid AS subscription_uuid, s.status, s.seats,
                s.current_period_start, s.current_period_end,
                v.uuid AS plan_version_uuid, v.plan_uuid, v.version_no,
                v.name AS plan_version_name, v.status AS plan_version_status,
                v.price_micros, v.currency, v.billing_model
           FROM subscription s
           JOIN plan_version v ON v.uuid = s.plan_version_uuid
          WHERE s.company_uuid = ?`,
        [uuid],
      ).catch(() => null)
    : null;

  const holds = hasHolds
    ? await rows<RowDataPacket>(
        control(),
        `SELECT source, status, reason, ref_type, ref_id, placed_by, placed_at
           FROM company_service_hold
          WHERE company_uuid = ? AND released_at IS NULL
          ORDER BY placed_at ASC`,
        [uuid],
      ).catch(() => [])
    : [];

  return {
    company: {
      uuid: company.uuid,
      name: company.name,
      created_at: company.created_at,
      deleted: company.deleted_at !== null,
      service_status: company.service_status ?? 'ACTIVE',
      service_status_known: company.service_status !== null,
      service_status_reason: company.service_status_reason,
      plan_uuid: company.plan_uuid,
      plan_status: company.plan_status,
      plan_expires_on: company.plan_expiration_date,
      organisation_uuid: company.website_uuid,
    },
    wallet: {
      credits: company.credits === null ? null : Number(company.credits),
      credits_micros: company.credits === null ? null : toMicros(company.credits),
      source: 'mycountrymobile_db.companies.credits',
    },
    counts: {
      numbers: await countIn('did_numbers', 'company_uuid', uuid),
      people: await countIn('users', 'company_uuid', uuid),
      sites: await countIn('sites', 'company_uuid', uuid),
      sources: {
        numbers: 'mycountrymobile_db.did_numbers',
        people: 'mycountrymobile_db.users',
        sites: 'mycountrymobile_db.sites',
      },
    },
    database: { ...database, db_name: company.db_name },
    recent_calls: {
      data: (calls.data as RowDataPacket[]).map(toDiagnosticCall),
      readable: calls.readable,
      source: calls.source,
      note: calls.note,
    },
    open_alerts: alerts.map((a) => ({
      rule_key: String(a['rule_key']),
      severity: String(a['severity']),
      title: String(a['title']),
      status: String(a['status']),
    })),
    spend_cap: cap,
    dunning: hasDunning
      ? { available: true, reason: null, data: dunningRows }
      : {
          available: false,
          reason: 'dunning_state does not exist in mcm_control. Lane PA-7 owns it.',
          data: null,
        },
    billing: {
      available: hasInvoices,
      reason: hasInvoices ? null : 'invoice does not exist in mcm_control. Lane PA-7 owns it.',
      open_invoices: openInvoices,
      open_invoice_count: openInvoices.length,
      amount_due_micros: amountDue,
      dunning_state: dunningRows,
    },
    subscription: {
      available: hasSubscriptions,
      reason: hasSubscriptions
        ? subscription === null
          ? 'This customer has no subscription row: they are still priced from companies.plan_uuid.'
          : null
        : 'subscription does not exist in mcm_control. Lane PA-6 owns it.',
      data: subscription,
    },
    service_holds: {
      available: hasHolds,
      reason: hasHolds
        ? holds.length === 0
          ? 'Nothing is holding this customer.'
          : null
        : 'company_service_hold does not exist in mcm_control.',
      data: holds,
    },
    usage_last_7_days: usage,
    data_as_of: new Date().toISOString(),
    sources: [
      'mycountrymobile_db.companies',
      'fact_daily_company_usage',
      'fraud_alert',
      'tenant call_history (bounded read)',
      ...(hasInvoices ? ['mcm_control.invoice', 'mcm_control.dunning_state'] : []),
      ...(hasSubscriptions ? ['mcm_control.subscription + plan_version'] : []),
      ...(hasHolds ? ['mcm_control.company_service_hold'] : []),
    ],
  };
}

function toDiagnosticCall(row: RowDataPacket): DiagnosticCall {
  return {
    uuid: (row['uuid'] as string | null) ?? null,
    startStamp: row['start_stamp'] ? new Date(row['start_stamp'] as Date).toISOString() : null,
    direction: (row['direction'] as string | null) ?? null,
    destination: (row['destination_number'] as string | null) ?? null,
    billsec: row['billsec'] === null || row['billsec'] === undefined ? null : Number(row['billsec']),
    hangupCause: (row['hangup_cause'] as string | null) ?? null,
  };
}

/** Everything the three pure diagnostics need, gathered once. */
export async function gatherDiagnosticInput(
  uuid: string,
  callUuid: string | null,
  now: Date,
): Promise<DiagnosticInput> {
  const record = await findCompanyRecord(uuid);
  const company: DiagnosticCompany | null =
    record === null
      ? null
      : {
          uuid: record.uuid,
          name: record.name,
          serviceStatus: record.service_status,
          serviceStatusReason: record.service_status_reason,
          deleted: record.deleted_at !== null,
          dbName: record.db_name,
          creditsMicros: record.credits === null ? null : toMicros(record.credits),
          planStatus: record.plan_status,
          planExpiresOn: record.plan_expiration_date
            ? new Date(record.plan_expiration_date).toISOString().slice(0, 10)
            : null,
        };

  const database = record === null ? null : await companyDatabaseShape(record.db_name);
  const calls =
    record === null
      ? { data: [], readable: false }
      : await lastCalls(record.db_name ?? '', 20).catch(() => ({ data: [], readable: false }));

  const alerts = await rows<RowDataPacket>(
    control(),
    `SELECT rule_key, severity, title FROM fraud_alert
      WHERE company_uuid = ? AND status = 'open' ORDER BY last_seen_at DESC LIMIT 10`,
    [uuid],
  );
  const cap = await one<RowDataPacket>(control(), 'SELECT * FROM company_spend_cap WHERE company_uuid = ?', [uuid]);
  const blocked = await rows<RowDataPacket>(
    control(),
    `SELECT prefix FROM fraud_destination_list
      WHERE risk = 'blocked' AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)`,
    [now, now],
  );

  return {
    company,
    database,
    userCount: await countIn('users', 'company_uuid', uuid),
    siteCount: await countIn('sites', 'company_uuid', uuid),
    numberCount: await countIn('did_numbers', 'company_uuid', uuid),
    recentCalls: (calls.data as RowDataPacket[]).map(toDiagnosticCall),
    callsReadable: calls.readable,
    openAlerts: alerts.map((a) => ({
      rule_key: String(a['rule_key']),
      severity: String(a['severity']),
      title: String(a['title']),
    })),
    spendCap:
      cap === null
        ? null
        : {
            capMicros: Number(cap['cap_micros']),
            window: String(cap['cap_window']),
            action: String(cap['action']),
            enabled: Number(cap['enabled']) === 1,
          },
    blockedPrefixes: blocked.map((b) => String(b['prefix'])),
    charge: callUuid === null ? null : await chargeFor(callUuid),
    now: now.toISOString(),
  };
}

async function chargeFor(callUuid: string): Promise<DiagnosticCharge | null> {
  const mainDb = config().db.mainDatabase;
  if (!(await tableExists(mainDb, 'usage_meter'))) return null;
  const meter = await one<RowDataPacket>(
    main(),
    `SELECT id, db_name, call_history_id, company_uuid, klass, minutes, rate, covered_min,
            would_charge, mode
       FROM usage_meter WHERE xml_cdr_uuid = ? LIMIT 1`,
    [callUuid],
  );
  if (meter === null) return null;

  let billingMode: 'report' | 'charge' | 'unknown' = 'unknown';
  if (await tableExists(mainDb, 'company_billing_mode')) {
    const row = await one<RowDataPacket>(
      main(),
      `SELECT mode FROM company_billing_mode WHERE ${collate('company_uuid')} = ${collate('?')}`,
      [meter['company_uuid']],
    );
    billingMode = row === null ? 'report' : (String(row['mode']) as 'report' | 'charge');
  } else if (String(meter['mode'] ?? '') !== '') {
    billingMode = String(meter['mode']) === 'charge' ? 'charge' : 'report';
  }

  let snapshotHash: string | null = null;
  let snapshotFound = false;
  if (await tableExists(mainDb, 'usage_meter_rating_snapshots')) {
    const snap = await one<RowDataPacket>(
      main(),
      `SELECT * FROM usage_meter_rating_snapshots WHERE db_name = ? AND call_history_id = ? LIMIT 1`,
      [meter['db_name'], meter['call_history_id']],
    ).catch(() => null);
    if (snap !== null) {
      snapshotFound = true;
      const hashKey = Object.keys(snap).find((k) => k.includes('hash'));
      snapshotHash = hashKey ? String(snap[hashKey]) : null;
    }
  }

  return {
    klass: (meter['klass'] as string | null) ?? null,
    minutes: meter['minutes'] === null ? null : Number(meter['minutes']),
    rate: meter['rate'] === null ? null : Number(meter['rate']),
    coveredMinutes: meter['covered_min'] === null ? null : Number(meter['covered_min']),
    wouldChargeMicros: toMicros(meter['would_charge'] as string | null),
    billingMode,
    snapshotHash,
    snapshotFound,
  };
}
