// Margin (pack D5), read-only, with its coverage printed next to it.
//
// Call Analytics prints Cost, Charge and Profit columns today and a real call
// shows 0.000 / 0.000 / blank. A margin worked out from 3% of the calls is not
// a margin, so every figure here carries the percentage of calls that actually
// have a cost row, and a margin with no coverage at all answers
// available: false with the reason - never a zero.
//
// Everything is read from the main database's own ledgers. There is no
// per-tenant connection anywhere in this file, and there must never be one:
// 83 tenant databases behind a report is how a reporting screen takes a
// platform down.

import type { RowDataPacket } from 'mysql2/promise';
import { main } from '../../db/pool';
import { one, rows } from '../../db/query';
import { formatMicros } from './money';

export type MarginDimension = 'company' | 'plan' | 'country' | 'carrier' | 'day';

/**
 * usage_meter.company_uuid is utf8mb4_0900_ai_ci and companies.uuid is
 * utf8mb4_unicode_ci. Measured on 181 on 21 September 2026. Nothing had ever
 * joined them, so it had never failed. Every join below names the collation.
 */
const JOIN_COLLATION = 'utf8mb4_unicode_ci';

const REVENUE_MICROS = 'CAST(ROUND(COALESCE(m.would_charge, 0) * 1000000) AS SIGNED)';

interface DimensionSql {
  key: string;
  label: string;
  joins: string;
}

function dimensionSql(dimension: MarginDimension): DimensionSql {
  switch (dimension) {
    case 'company':
      return {
        key: 'm.company_uuid',
        label: `COALESCE(co.name, m.company_uuid)`,
        joins: `LEFT JOIN companies co ON co.uuid = m.company_uuid COLLATE ${JOIN_COLLATION}`,
      };
    case 'plan':
      return {
        key: 'm.plan_uuid',
        label: `COALESCE(pl.plan_name, m.plan_uuid)`,
        joins: `LEFT JOIN plans pl ON pl.uuid = m.plan_uuid COLLATE ${JOIN_COLLATION}`,
      };
    case 'country':
      return { key: 'm.iso2', label: 'COALESCE(m.iso2, m.destination)', joins: '' };
    case 'carrier':
      return {
        key: 'att.provider_uuid',
        label: `COALESCE(pr.name, att.carrier_label, att.carrier_host, 'unattributed')`,
        joins:
          `LEFT JOIN call_carrier_attribution att
             ON att.db_name = m.db_name COLLATE ${JOIN_COLLATION}
            AND att.call_history_id = m.call_history_id
           LEFT JOIN providers pr ON pr.uuid = att.provider_uuid COLLATE ${JOIN_COLLATION}`,
      };
    case 'day':
    default:
      return { key: 'DATE(m.start_stamp)', label: 'DATE(m.start_stamp)', joins: '' };
  }
}

export async function tableExists(name: string): Promise<boolean> {
  const row = await one<RowDataPacket>(
    main(),
    `SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [name],
  );
  return Number(row?.['n'] ?? 0) > 0;
}

export interface MarginRow {
  key: string | null;
  label: string;
  calls: number;
  calls_with_cost: number;
  coverage_percent: number;
  revenue_micros: number;
  revenue: string;
  cost_micros: number;
  cost: string;
  margin_micros: number;
  margin: string;
  margin_percent: number | null;
  available: boolean;
  reason: string | null;
}

export interface MarginTotals {
  calls: number;
  calls_with_cost: number;
  coverage_percent: number;
  revenue_micros: number;
  revenue: string;
  /**
   * NULL when no call in the period has a cost row. A zero here would read as
   * "we spent nothing", which is not what "we do not know" means.
   */
  cost_micros: number | null;
  cost: string | null;
  margin_micros: number | null;
  margin: string | null;
}

export interface MarginReport {
  available: boolean;
  reason: string | null;
  dimension: MarginDimension;
  from: string;
  to: string;
  basis: 'would_charge';
  currency: string;
  /**
   * NULL when `available` is false. Audit defect D-PA6-1: this used to be a
   * block of zeros beside `available: false`, and a console that rendered it
   * without checking the flag first would print $0.00 profit as if it were
   * measured. There is no figure, so there is no figure in the response.
   */
  totals: MarginTotals | null;
  rows: MarginRow[];
  note: string;
}

export interface MarginQuery {
  dimension: MarginDimension;
  from: Date;
  to: Date;
  companyUuid?: string | null;
  limit: number;
}

function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 10000) / 100;
}

function unavailable(query: MarginQuery, reason: string, note: string): MarginReport {
  return {
    available: false,
    reason,
    dimension: query.dimension,
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    basis: 'would_charge',
    currency: 'USD',
    // Not a block of zeros. See MarginReport.totals.
    totals: null,
    rows: [],
    note,
  };
}

export async function marginBy(query: MarginQuery): Promise<MarginReport> {
  if (!(await tableExists('usage_meter'))) {
    return unavailable(
      query,
      'NO_USAGE_LEDGER',
      'There is no usage_meter table in this database, so there is nothing to work a margin out from.',
    );
  }
  if (!(await tableExists('usage_cost'))) {
    return unavailable(
      query,
      'NO_COST_LEDGER',
      'The cost ledger (usage_cost) does not exist here yet. It is lane PA-4’s migration 003, and until it is run and cost rows are written there is no cost to subtract. A margin will not be invented in the meantime.',
    );
  }
  if (query.dimension === 'carrier' && !(await tableExists('call_carrier_attribution'))) {
    return unavailable(
      query,
      'NO_CARRIER_ATTRIBUTION',
      'Margin by carrier needs call_carrier_attribution, lane PA-4’s migration 001. Without it we do not know which carrier carried which minute.',
    );
  }

  const dim = dimensionSql(query.dimension);
  const params: unknown[] = [query.from, query.to];
  let scope = 'm.start_stamp BETWEEN ? AND ?';
  if (query.companyUuid) {
    scope += ` AND m.company_uuid COLLATE ${JOIN_COLLATION} = ?`;
    params.push(query.companyUuid);
  }
  params.push(query.limit);

  // usage_cost holds one row per cost type, so it is rolled up to one row per
  // metered call BEFORE the join. Joining it directly would count the revenue
  // of a call with two cost types twice.
  const found = await rows<RowDataPacket>(
    main(),
    `SELECT ${dim.key} AS dim_key,
            ${dim.label} AS dim_label,
            COUNT(*) AS calls,
            SUM(uc.cost_micros IS NOT NULL) AS calls_with_cost,
            COALESCE(SUM(${REVENUE_MICROS}), 0) AS revenue_micros,
            COALESCE(SUM(uc.cost_micros), 0) AS cost_micros
       FROM usage_meter m
       LEFT JOIN (SELECT usage_meter_id, SUM(cost_micros) AS cost_micros
                    FROM usage_cost GROUP BY usage_meter_id) uc
              ON uc.usage_meter_id = m.id
       ${dim.joins}
      WHERE ${scope}
      GROUP BY dim_key, dim_label
      ORDER BY revenue_micros DESC
      LIMIT ?`,
    params,
  );

  const marginRows: MarginRow[] = found.map((r) => {
    const calls = Number(r['calls'] ?? 0);
    const withCost = Number(r['calls_with_cost'] ?? 0);
    const revenue = Number(r['revenue_micros'] ?? 0);
    const cost = Number(r['cost_micros'] ?? 0);
    const coverage = percent(withCost, calls);
    return {
      key: r['dim_key'] === null ? null : String(r['dim_key']),
      label: String(r['dim_label'] ?? 'unknown'),
      calls,
      calls_with_cost: withCost,
      coverage_percent: coverage,
      revenue_micros: revenue,
      revenue: formatMicros(revenue, 4),
      cost_micros: cost,
      cost: formatMicros(cost, 4),
      margin_micros: revenue - cost,
      margin: formatMicros(revenue - cost, 4),
      margin_percent: revenue === 0 ? null : Math.round(((revenue - cost) / revenue) * 10000) / 100,
      available: withCost > 0,
      reason: withCost > 0 ? null : 'no call in this group has a cost row, so this margin is only what we charged',
    };
  });

  const totalCalls = marginRows.reduce((s, r) => s + r.calls, 0);
  const totalWithCost = marginRows.reduce((s, r) => s + r.calls_with_cost, 0);
  const totalRevenue = marginRows.reduce((s, r) => s + r.revenue_micros, 0);
  const totalCost = marginRows.reduce((s, r) => s + r.cost_micros, 0);
  const coverage = percent(totalWithCost, totalCalls);

  if (totalCalls === 0) {
    return unavailable(
      query,
      'NO_CALLS_IN_PERIOD',
      'The usage ledger holds no calls in that period, so there is nothing to work a margin out from.',
    );
  }
  if (totalWithCost === 0) {
    const report = unavailable(
      query,
      'NO_COST_COVERAGE',
      `${String(totalCalls)} calls in that period and not one of them has a cost row. There is no buy-side rate card on this platform (pack D1), so cost cannot be worked out yet and a margin will not be invented. Load a Buy card and run the cost meter first.`,
    );
    // Revenue IS known here, so it is reported. Cost and margin are not, so
    // they are null rather than zero (audit defect D-PA6-1).
    report.totals = {
      calls: totalCalls,
      calls_with_cost: 0,
      coverage_percent: 0,
      revenue_micros: totalRevenue,
      revenue: formatMicros(totalRevenue, 4),
      cost_micros: null,
      cost: null,
      margin_micros: null,
      margin: null,
    };
    return report;
  }

  return {
    available: true,
    reason: null,
    dimension: query.dimension,
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    basis: 'would_charge',
    currency: 'USD',
    totals: {
      calls: totalCalls,
      calls_with_cost: totalWithCost,
      coverage_percent: coverage,
      revenue_micros: totalRevenue,
      revenue: formatMicros(totalRevenue, 4),
      cost_micros: totalCost,
      cost: formatMicros(totalCost, 4),
      margin_micros: totalRevenue - totalCost,
      margin: formatMicros(totalRevenue - totalCost, 4),
    },
    rows: marginRows,
    note:
      coverage >= 99
        ? 'Nearly every call has a cost row, so this margin can be read as it stands.'
        : `Only ${String(coverage)}% of the calls in this period have a cost row. The margin below is worked out from those, and is not the whole picture. Do not quote it without this figure beside it.`,
  };
}

export interface CoverageReport {
  from: string;
  to: string;
  calls: number;
  calls_with_cost: number;
  coverage_percent: number;
  cost_rows: number;
  cost_types: { cost_type: string; rows: number }[];
  buy_cards: number;
  control: { usage_rows_all_time: number; note: string };
  note: string;
}

/** The figure that decides whether a margin means anything. It comes first, on purpose. */
export async function coverage(from: Date, to: Date): Promise<CoverageReport> {
  const hasCost = await tableExists('usage_cost');
  const calls = Number(
    (
      await one<RowDataPacket>(
        main(),
        'SELECT COUNT(*) AS n FROM usage_meter WHERE start_stamp BETWEEN ? AND ?',
        [from, to],
      )
    )?.['n'] ?? 0,
  );
  const allTime = Number(
    (await one<RowDataPacket>(main(), 'SELECT COUNT(*) AS n FROM usage_meter'))?.['n'] ?? 0,
  );
  const withCost = hasCost
    ? Number(
        (
          await one<RowDataPacket>(
            main(),
            `SELECT COUNT(DISTINCT m.id) AS n FROM usage_meter m
               JOIN usage_cost uc ON uc.usage_meter_id = m.id
              WHERE m.start_stamp BETWEEN ? AND ?`,
            [from, to],
          )
        )?.['n'] ?? 0,
      )
    : 0;
  const costTypes = hasCost
    ? await rows<RowDataPacket>(main(), 'SELECT cost_type, COUNT(*) AS rows_n FROM usage_cost GROUP BY cost_type')
    : [];
  const buyCards = Number(
    (await one<RowDataPacket>(main(), `SELECT COUNT(*) AS n FROM ratecards WHERE type = 'Buy'`))?.['n'] ?? 0,
  );

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    calls,
    calls_with_cost: withCost,
    coverage_percent: percent(withCost, calls),
    cost_rows: costTypes.reduce((s, r) => s + Number(r['rows_n'] ?? 0), 0),
    cost_types: costTypes.map((r) => ({ cost_type: String(r['cost_type']), rows: Number(r['rows_n'] ?? 0) })),
    buy_cards: buyCards,
    control: {
      usage_rows_all_time: allTime,
      note:
        allTime > 0
          ? 'The usage ledger does hold rows, so a zero above is about this period or about cost, not about the query.'
          : 'The usage ledger is empty altogether, so a zero above proves nothing about cost.',
    },
    note: !hasCost
      ? 'There is no usage_cost table here. Cost coverage is zero because the ledger does not exist, not because the calls were free.'
      : buyCards === 0
        ? 'There is no Buy rate card on the platform, so no cost can be worked out for a call. That is pack defect D1, and it is why coverage is what it is.'
        : `${String(withCost)} of ${String(calls)} calls in this period have a cost row.`,
  };
}
