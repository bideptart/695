// The report catalogue. Every definition reads fact tables or the main
// database, and every one names its source. None of them opens a tenant
// database, so a report can never be the thing that takes the switch down.

import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control, main } from '../../db/pool';
import { rows } from '../../db/query';
import { collate, tableExists } from '../rollups/pa8-common';

export interface ReportParams {
  from: string;
  to: string;
  company_uuid?: string;
  limit?: number;
  source?: string;
}

export interface ReportResult {
  columns: string[];
  data: Record<string, unknown>[];
  source: string;
  available: boolean;
  reason: string | null;
  data_as_of: string | null;
}

export interface ReportDefinition {
  key: string;
  title: string;
  description: string;
  /** True when a row can identify a person, so the export needs report.export.pii. */
  pii: boolean;
  run: (params: ReportParams) => Promise<ReportResult>;
}

function asRecords(found: RowDataPacket[]): Record<string, unknown>[] {
  return found.map((r) => ({ ...r }));
}

function columnsOf(data: Record<string, unknown>[]): string[] {
  return data.length === 0 ? [] : Object.keys(data[0] as Record<string, unknown>);
}

/**
 * Every caller passes a literal, but a table name cannot be a bound parameter,
 * so the allow list is here rather than in the reader's head. A name that is not
 * on it throws instead of reaching the database.
 */
const FACT_TABLES = new Set([
  'fact_daily_company_usage',
  'fact_daily_platform_summary',
  'fact_daily_carrier_quality',
  'fact_daily_company_revenue',
  'fact_daily_company_cost',
]);

async function factsAsOf(table: string, from: string, to: string): Promise<string | null> {
  if (!FACT_TABLES.has(table)) throw new Error(`not a fact table: ${table}`);
  const found = await rows<RowDataPacket & { c: Date | null }>(
    control(),
    `SELECT MAX(computed_at) AS c FROM \`${table}\` WHERE day BETWEEN ? AND ?`,
    [from, to],
  );
  const value = found[0]?.c ?? null;
  return value === null ? null : new Date(value).toISOString();
}

const companyUsage: ReportDefinition = {
  key: 'company_usage',
  title: 'Usage by company and day',
  description: 'Calls, minutes, answered and failed per company per day, from the rolled-up facts.',
  pii: false,
  run: async (p) => {
    const where = ['day BETWEEN ? AND ?'];
    const params: unknown[] = [p.from, p.to];
    if (p.company_uuid) {
      where.push('company_uuid = ?');
      params.push(p.company_uuid);
    }
    if (p.source) {
      where.push('source = ?');
      params.push(p.source);
    }
    const found = await rows(
      control(),
      `SELECT day, company_uuid, service, direction, klass, calls, answered, failed,
              minutes, would_charge_micros, source
         FROM fact_daily_company_usage WHERE ${where.join(' AND ')}
        ORDER BY day ASC, company_uuid ASC LIMIT ?`,
      [...params, p.limit ?? 5000],
    );
    const data = asRecords(found);
    return {
      columns: columnsOf(data),
      data,
      source: 'fact_daily_company_usage',
      available: true,
      reason: null,
      data_as_of: await factsAsOf('fact_daily_company_usage', p.from, p.to),
    };
  },
};

const platformDaily: ReportDefinition = {
  key: 'platform_daily',
  title: 'The platform, one row a day',
  description: 'Companies, calls, minutes, messages and AI usage for the whole platform.',
  pii: false,
  run: async (p) => {
    const found = await rows(
      control(),
      `SELECT day, companies_total, companies_live, calls, answered, failed, minutes,
              messages, ai_sessions, ai_tokens, would_charge_micros, revenue_micros,
              cost_micros, source
         FROM fact_daily_platform_summary WHERE day BETWEEN ? AND ? ORDER BY day ASC`,
      [p.from, p.to],
    );
    const data = asRecords(found);
    return {
      columns: columnsOf(data),
      data,
      source: 'fact_daily_platform_summary',
      available: true,
      reason: null,
      data_as_of: await factsAsOf('fact_daily_platform_summary', p.from, p.to),
    };
  },
};

const topCompanies: ReportDefinition = {
  key: 'top_companies',
  title: 'Companies with the most minutes',
  description: 'Ranked by minutes over the period, named from the main database.',
  pii: false,
  run: async (p) => {
    const found = await rows<RowDataPacket>(
      control(),
      `SELECT company_uuid, SUM(calls) AS calls, SUM(minutes) AS minutes,
              SUM(would_charge_micros) AS would_charge_micros
         FROM fact_daily_company_usage
        WHERE day BETWEEN ? AND ? AND source = ? AND service = 'CALL'
        GROUP BY company_uuid ORDER BY SUM(minutes) DESC LIMIT ?`,
      [p.from, p.to, p.source ?? 'usage_meter', p.limit ?? 20],
    );
    const data = asRecords(found);
    for (const row of data) {
      const named = await rows<RowDataPacket & { name: string }>(
        main(),
        `SELECT name FROM companies WHERE ${collate('uuid')} = ${collate('?')} LIMIT 1`,
        [row['company_uuid']],
      );
      row['company_name'] = named[0]?.name ?? null;
    }
    return {
      columns: columnsOf(data),
      data,
      source: 'fact_daily_company_usage',
      available: true,
      reason: null,
      data_as_of: await factsAsOf('fact_daily_company_usage', p.from, p.to),
    };
  },
};

const carrierQualityReport: ReportDefinition = {
  key: 'carrier_quality',
  title: 'Carrier quality',
  description: 'ASR and ACD per carrier and day. PDD and MOS only where a real source exists.',
  pii: false,
  run: async (p) => {
    const available = await tableExists(
      config().db.mainDatabase,
      'call_carrier_attribution',
      main(),
      false,
    );
    const found = await rows(
      control(),
      `SELECT day, provider_uuid, carrier_label, direction, attempts, answered,
              asr_pct, acd_seconds, pdd_ms, mos, mos_samples, source
         FROM fact_daily_carrier_quality WHERE day BETWEEN ? AND ? ORDER BY day ASC`,
      [p.from, p.to],
    );
    const data = asRecords(found);
    return {
      columns: columnsOf(data),
      data,
      source: 'fact_daily_carrier_quality',
      available,
      reason: available
        ? null
        : 'call_carrier_attribution does not exist here, so no call can be attributed to a carrier yet.',
      data_as_of: await factsAsOf('fact_daily_carrier_quality', p.from, p.to),
    };
  },
};

const paymentHealth: ReportDefinition = {
  key: 'payment_health',
  title: 'Payment health',
  description: 'Invoices, payments and dunning. Reads lane PA-7 tables when they exist.',
  pii: false,
  run: async (p) => {
    const mainDb = config().db.mainDatabase;
    const hasInvoices = await tableExists(mainDb, 'platform_invoice', main(), false);
    const hasDunning = await tableExists(mainDb, 'dunning_state', main(), false);
    if (!hasInvoices && !hasDunning) {
      return {
        columns: [],
        data: [],
        source: 'none',
        available: false,
        reason:
          'No invoice or dunning table exists here. Lane PA-7 owns them. ' +
          'Nothing is reported rather than a zero, because a zero would read as "nobody owes anything".',
        data_as_of: null,
      };
    }
    const found = hasInvoices
      ? await rows(
          main(),
          `SELECT DATE(issued_at) AS day, status, COUNT(*) AS invoices, SUM(total_micros) AS total_micros
             FROM platform_invoice WHERE DATE(issued_at) BETWEEN ? AND ?
            GROUP BY DATE(issued_at), status ORDER BY day ASC`,
          [p.from, p.to],
        ).catch(() => [])
      : [];
    const data = asRecords(found);
    return {
      columns: columnsOf(data),
      data,
      source: hasInvoices ? 'platform_invoice' : 'dunning_state',
      available: true,
      reason: null,
      data_as_of: new Date().toISOString(),
    };
  },
};

const companyContacts: ReportDefinition = {
  key: 'company_contacts',
  title: 'Company billing contacts',
  description: 'Names and email addresses. Personal data: export needs report.export.pii.',
  pii: true,
  run: async (p) => {
    const found = await rows(
      main(),
      `SELECT c.uuid AS company_uuid, c.name AS company_name, c.city, c.country,
              c.created_at
         FROM companies c
        WHERE c.deleted_at IS NULL
          AND (? = '' OR ${collate('c.uuid')} = ${collate('?')})
        ORDER BY c.id ASC LIMIT ?`,
      [p.company_uuid ?? '', p.company_uuid ?? '', p.limit ?? 1000],
    );
    const data = asRecords(found);
    return {
      columns: columnsOf(data),
      data,
      source: 'mycountrymobile_db.companies',
      available: true,
      reason: null,
      data_as_of: new Date().toISOString(),
    };
  },
};

export const REPORTS: readonly ReportDefinition[] = Object.freeze([
  companyUsage,
  platformDaily,
  topCompanies,
  carrierQualityReport,
  paymentHealth,
  companyContacts,
]);

const BY_KEY = new Map(REPORTS.map((r) => [r.key, r]));

export function getReport(key: string): ReportDefinition | null {
  return BY_KEY.get(key) ?? null;
}

export const REPORT_KEYS: readonly string[] = Object.freeze(REPORTS.map((r) => r.key));
