// The serving side. Reads fact tables and the main database only.
//
// It must never import the collector or the tenant pool: a report must not be
// able to open 83 connections while somebody is on a call. There is a test that
// fails if this file, or anything else on a serving path, imports either.

import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control, main } from '../../db/pool';
import { one, rows, scalar } from '../../db/query';
import { collate, parseJson, tableExists } from './pa8-common';

export interface UsageFactRow extends RowDataPacket {
  day: string;
  company_uuid: string;
  db_name: string;
  service: string;
  direction: string;
  klass: string;
  calls: number;
  answered: number;
  failed: number;
  minutes: string;
  units: string;
  ai_sessions: number;
  ai_tokens: number;
  would_charge_micros: number;
  source: string;
  computed_at: Date;
}

export interface UsageQuery {
  dayFrom: string;
  dayTo: string;
  companyUuid?: string;
  source?: string;
  service?: string;
  limit: number;
}

export async function usageFacts(q: UsageQuery): Promise<UsageFactRow[]> {
  const where = ['day BETWEEN ? AND ?'];
  const params: unknown[] = [q.dayFrom, q.dayTo];
  if (q.companyUuid) {
    where.push('company_uuid = ?');
    params.push(q.companyUuid);
  }
  if (q.source) {
    where.push('source = ?');
    params.push(q.source);
  }
  if (q.service) {
    where.push('service = ?');
    params.push(q.service);
  }
  return rows<UsageFactRow>(
    control(),
    `SELECT * FROM fact_daily_company_usage WHERE ${where.join(' AND ')}
      ORDER BY day ASC, company_uuid ASC LIMIT ?`,
    [...params, q.limit],
  );
}

/** The newest computed_at across the facts a caller is about to read. */
export async function dataAsOf(table: string, dayFrom: string, dayTo: string): Promise<string | null> {
  const allowed = new Set([
    'fact_daily_company_usage',
    'fact_daily_platform_summary',
    'fact_daily_carrier_quality',
    'fact_daily_company_revenue',
    'fact_daily_company_cost',
  ]);
  if (!allowed.has(table)) throw new Error(`not a fact table: ${table}`);
  const found = await scalar<Date>(
    control(),
    `SELECT MAX(computed_at) AS c FROM \`${table}\` WHERE day BETWEEN ? AND ?`,
    [dayFrom, dayTo],
  );
  return found === null ? null : new Date(found).toISOString();
}

export interface PlatformSummaryRow extends RowDataPacket {
  day: string;
  companies_total: number;
  companies_live: number;
  companies_by_state: string | null;
  calls: number;
  answered: number;
  failed: number;
  minutes: string;
  messages: number;
  ai_sessions: number;
  ai_tokens: number;
  would_charge_micros: number;
  revenue_micros: number | null;
  cost_micros: number | null;
  source: string;
  computed_at: Date;
}

export async function platformSummary(dayFrom: string, dayTo: string): Promise<PlatformSummaryRow[]> {
  return rows<PlatformSummaryRow>(
    control(),
    'SELECT * FROM fact_daily_platform_summary WHERE day BETWEEN ? AND ? ORDER BY day ASC',
    [dayFrom, dayTo],
  );
}

export interface CarrierQualityRow extends RowDataPacket {
  day: string;
  provider_uuid: string;
  carrier_label: string;
  direction: string;
  attempts: number;
  answered: number;
  asr_pct: string | null;
  acd_seconds: string | null;
  pdd_ms: string | null;
  pdd_source: string | null;
  mos: string | null;
  mos_source: string | null;
  mos_samples: number;
  source: string;
  computed_at: Date;
}

export async function carrierQuality(dayFrom: string, dayTo: string): Promise<CarrierQualityRow[]> {
  return rows<CarrierQualityRow>(
    control(),
    `SELECT * FROM fact_daily_carrier_quality WHERE day BETWEEN ? AND ?
      ORDER BY day ASC, attempts DESC`,
    [dayFrom, dayTo],
  );
}

export interface CompaniesByState {
  states: Record<string, number>;
  total: number;
  live: number;
  source: string;
}

/** Straight from the main database, so the figure can be counted by hand against it. */
export async function companiesByState(): Promise<CompaniesByState> {
  const total = Number((await scalar<number>(main(), 'SELECT COUNT(*) AS c FROM companies')) ?? 0);
  const live = Number(
    (await scalar<number>(main(), 'SELECT COUNT(*) AS c FROM companies WHERE deleted_at IS NULL')) ?? 0,
  );
  const states: Record<string, number> = {};
  try {
    const found = await rows<RowDataPacket & { state: string | null; n: number }>(
      main(),
      `SELECT COALESCE(service_status, 'ACTIVE') AS state, COUNT(*) AS n
         FROM companies WHERE deleted_at IS NULL GROUP BY COALESCE(service_status, 'ACTIVE')`,
    );
    for (const r of found) states[r.state ?? 'ACTIVE'] = Number(r.n);
  } catch {
    // The service_status column belongs to contract 3.5 and may not be applied yet.
    states['ACTIVE'] = live;
  }
  return { states, total, live, source: 'mycountrymobile_db.companies' };
}

export interface TopCompanyRow extends RowDataPacket {
  company_uuid: string;
  company_name: string | null;
  calls: number;
  minutes: string;
  would_charge_micros: number;
}

/** The collation is named because usage facts and companies.uuid differ on 181. */
export async function topCompanies(
  dayFrom: string,
  dayTo: string,
  limit: number,
  source = 'usage_meter',
): Promise<TopCompanyRow[]> {
  const facts = await rows<RowDataPacket & TopCompanyRow>(
    control(),
    `SELECT company_uuid, SUM(calls) AS calls, SUM(minutes) AS minutes,
            SUM(would_charge_micros) AS would_charge_micros
       FROM fact_daily_company_usage
      WHERE day BETWEEN ? AND ? AND source = ? AND service = 'CALL'
      GROUP BY company_uuid ORDER BY SUM(minutes) DESC LIMIT ?`,
    [dayFrom, dayTo, source, limit],
  );
  for (const row of facts) {
    const named = await one<RowDataPacket & { name: string }>(
      main(),
      `SELECT name FROM companies WHERE ${collate('uuid')} = ${collate('?')} LIMIT 1`,
      [row.company_uuid],
    );
    row.company_name = named?.name ?? null;
  }
  return facts;
}

export interface LedgerAvailability {
  revenue: { available: boolean; source: string | null; reason: string | null };
  cost: { available: boolean; source: string | null; reason: string | null };
}

/**
 * Whether the money lanes have landed. Absent is reported as absent. A screen
 * that reads this must print "not available", never a zero.
 */
export async function ledgerAvailability(): Promise<LedgerAvailability> {
  const mainDb = config().db.mainDatabase;
  const hasWallet = await tableExists(mainDb, 'wallet_transaction', main(), false);
  const hasCost = await tableExists(mainDb, 'usage_cost', main(), false);
  return {
    revenue: hasWallet
      ? { available: true, source: 'wallet_transaction', reason: null }
      : {
          available: false,
          source: null,
          reason: 'No revenue ledger exists yet. Lanes PA-4 and PA-7 own it.',
        },
    cost: hasCost
      ? { available: true, source: 'usage_cost', reason: null }
      : {
          available: false,
          source: null,
          reason: 'No cost ledger exists yet. Lanes PA-4 and PA-6 own it.',
        },
  };
}

export interface RunRow extends RowDataPacket {
  uuid: string;
  kind: string;
  day_from: string;
  day_to: string;
  status: string;
  started_at: Date;
  finished_at: Date | null;
  tenants_total: number;
  tenants_done: number;
  tenants_failed: number;
  tenants_skipped: number;
  peak_tenant_connections: number;
  connection_ceiling: number;
  backoff_events: number;
  rows_written: number;
  error: string | null;
}

export async function listRuns(limit: number): Promise<RunRow[]> {
  return rows<RunRow>(control(), 'SELECT * FROM rollup_run ORDER BY started_at DESC LIMIT ?', [limit]);
}

export async function runSteps(runUuid: string, limit: number): Promise<RowDataPacket[]> {
  return rows(
    control(),
    'SELECT * FROM rollup_tenant_step WHERE run_uuid = ? ORDER BY id ASC LIMIT ?',
    [runUuid, limit],
  );
}

export interface ControlView {
  kill_switch: boolean;
  connection_ceiling: number;
  per_tenant_budget_ms: number;
  threads_connected_ceiling: number;
}

export async function collectorControl(): Promise<ControlView> {
  const row = await one<RowDataPacket>(control(), 'SELECT * FROM rollup_control WHERE id = 1');
  return {
    kill_switch: Number(row?.['kill_switch'] ?? 0) === 1,
    connection_ceiling: Number(row?.['connection_ceiling'] ?? 2),
    per_tenant_budget_ms: Number(row?.['per_tenant_budget_ms'] ?? 5000),
    threads_connected_ceiling: Number(row?.['threads_connected_ceiling'] ?? 120),
  };
}

export function statesOf(row: PlatformSummaryRow): Record<string, number> {
  return parseJson<Record<string, number>>(row.companies_by_state, {});
}
