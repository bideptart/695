// Revenue metrics (pack E7). Every figure here carries the formula that made
// it, in the response, because the dashboard's US$4,201 could not be reproduced
// by any query and that must not happen again.
//
// The primary figures come from invoices and the ledger. A separate "legacy"
// view is computed from `billings` for the period before invoices existed, and
// is labelled as such wherever it appears.

import { control, main } from '../../db/pool';
import { one, rows, type Executor, type Row } from '../../db/query';
import { netRevenueMicros } from '../invoices/ledger';
import { decimalToMicros, toMicros } from '../invoices/money';
import type { Period } from '../invoices/period';

export const FORMULAS: Record<string, string> = {
  billed_net_micros:
    'Sum of subtotal_micros over invoices issued inside the period whose status is not void. Tax is excluded: tax is not revenue.',
  credits_net_micros:
    'Sum of subtotal_micros over credit notes issued inside the period. Tax excluded, same reason.',
  net_revenue_micros: 'billed_net_micros minus credits_net_micros.',
  ledger_revenue_micros:
    'Credits to ledger account 4000 minus debits to account 4000, posted inside the period. Must equal net_revenue_micros.',
  collected_micros:
    'Sum of amount_micros over payment attempts with status succeeded, completed inside the period.',
  mrr_micros:
    'Sum over subscription lines on invoices issued inside the period of amount_micros divided by the plan duration in months. A yearly plan contributes one twelfth.',
  arr_micros: 'mrr_micros multiplied by twelve.',
  arpu_micros:
    'mrr_micros divided by the number of distinct companies carrying a subscription line in the period. Zero companies gives zero, not an error.',
  logo_churn_rate:
    'Companies invoiced in the previous period and not in this one, divided by companies invoiced in the previous period.',
  revenue_churn_rate:
    'Net revenue in the previous period from companies that were not invoiced in this period, divided by net revenue in the previous period.',
  collected_vs_billed_rate: 'collected_micros divided by the total_micros billed in the period.',
  failed_payment_rate:
    'Failed payment attempts divided by all completed attempts in the period, by count and separately by value.',
  ageing_buckets:
    'Outstanding amount_due_micros on issued and partially paid invoices, grouped by whole days past due_at as of the moment asked.',
};

export interface RevenueMetrics {
  period: Period;
  currency: string;
  billed_net_micros: number;
  billed_total_micros: number;
  tax_micros: number;
  credits_net_micros: number;
  net_revenue_micros: number;
  ledger_revenue_micros: number;
  collected_micros: number;
  collected_vs_billed_rate: number;
  mrr_micros: number;
  arr_micros: number;
  arpu_micros: number;
  paying_companies: number;
  invoices_issued: number;
  logo_churn_rate: number;
  revenue_churn_rate: number;
  failed_payment_count: number;
  failed_payment_micros: number;
  failed_payment_rate_by_count: number;
  failed_payment_rate_by_value: number;
  formulas: Record<string, string>;
}

interface TotalsRow extends Row {
  invoices: number;
  subtotal: string | number | null;
  tax: string | number | null;
  total: string | number | null;
}

async function invoiceTotals(period: Period, ex: Executor): Promise<TotalsRow> {
  const found = await one<TotalsRow>(
    ex,
    `SELECT COUNT(*) AS invoices,
            COALESCE(SUM(subtotal_micros), 0) AS subtotal,
            COALESCE(SUM(tax_micros), 0) AS tax,
            COALESCE(SUM(total_micros), 0) AS total
       FROM invoice
      WHERE status <> 'void'
        AND issued_at IS NOT NULL
        AND issued_at >= ? AND issued_at < DATE_ADD(?, INTERVAL 1 DAY)`,
    [period.start, period.end],
  );
  return (
    found ?? ({ invoices: 0, subtotal: 0, tax: 0, total: 0 } as TotalsRow)
  );
}

async function creditTotals(period: Period, ex: Executor): Promise<{ net: number; total: number }> {
  const found = await one<Row & { net: string | number | null; total: string | number | null }>(
    ex,
    `SELECT COALESCE(SUM(subtotal_micros), 0) AS net, COALESCE(SUM(total_micros), 0) AS total
       FROM credit_note
      WHERE status = 'issued'
        AND issued_at >= ? AND issued_at < DATE_ADD(?, INTERVAL 1 DAY)`,
    [period.start, period.end],
  );
  return { net: toMicros(found?.net ?? 0), total: toMicros(found?.total ?? 0) };
}

async function mrrParts(
  period: Period,
  ex: Executor,
): Promise<{ mrr: number; companies: number }> {
  const found = await rows<Row & { company_uuid: string; monthly: string | number | null }>(
    ex,
    `SELECT i.company_uuid,
            SUM(l.amount_micros /
                GREATEST(1, COALESCE(JSON_EXTRACT(l.source_detail, '$.plan_duration_months'), 1))) AS monthly
       FROM invoice_line l
       JOIN invoice i ON i.uuid = l.invoice_uuid
      WHERE l.kind = 'subscription'
        AND i.status <> 'void'
        AND i.issued_at IS NOT NULL
        AND i.issued_at >= ? AND i.issued_at < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY i.company_uuid`,
    [period.start, period.end],
  );
  const mrr = found.reduce((a, r) => a + Math.round(Number(r.monthly ?? 0)), 0);
  return { mrr, companies: found.length };
}

async function companiesInvoiced(period: Period, ex: Executor): Promise<Set<string>> {
  const found = await rows<Row & { company_uuid: string }>(
    ex,
    `SELECT DISTINCT company_uuid FROM invoice
      WHERE status <> 'void' AND issued_at IS NOT NULL
        AND issued_at >= ? AND issued_at < DATE_ADD(?, INTERVAL 1 DAY)`,
    [period.start, period.end],
  );
  return new Set(found.map((r) => r.company_uuid));
}

async function netRevenueForCompanies(
  period: Period,
  companies: readonly string[],
  ex: Executor,
): Promise<number> {
  if (companies.length === 0) return 0;
  const marks = companies.map(() => '?').join(',');
  const found = await one<Row & { net: string | number | null }>(
    ex,
    `SELECT COALESCE(SUM(subtotal_micros), 0) AS net FROM invoice
      WHERE status <> 'void' AND issued_at IS NOT NULL
        AND issued_at >= ? AND issued_at < DATE_ADD(?, INTERVAL 1 DAY)
        AND company_uuid IN (${marks})`,
    [period.start, period.end, ...companies],
  );
  return toMicros(found?.net ?? 0);
}

async function paymentTotals(
  period: Period,
  ex: Executor,
): Promise<{ collected: number; failedCount: number; failedMicros: number; total: number }> {
  const found = await rows<Row & { status: string; c: number; micros: string | number | null }>(
    ex,
    `SELECT status, COUNT(*) AS c, COALESCE(SUM(amount_micros), 0) AS micros
       FROM payment_attempt
      WHERE completed_at IS NOT NULL
        AND completed_at >= ? AND completed_at < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY status`,
    [period.start, period.end],
  );
  let collected = 0;
  let failedCount = 0;
  let failedMicros = 0;
  let total = 0;
  for (const r of found) {
    total += Number(r.c);
    if (r.status === 'succeeded') collected += toMicros(r.micros);
    if (r.status === 'failed') {
      failedCount += Number(r.c);
      failedMicros += toMicros(r.micros);
    }
  }
  return { collected, failedCount, failedMicros, total };
}

function rate(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : Number((numerator / denominator).toFixed(6));
}

/** Everything in one pass, each figure with a formula the reader can check. */
export async function revenueMetrics(
  period: Period,
  previous: Period | null,
  currency = 'USD',
  ex: Executor = control(),
): Promise<RevenueMetrics> {
  const totals = await invoiceTotals(period, ex);
  const credits = await creditTotals(period, ex);
  const { mrr, companies } = await mrrParts(period, ex);
  const payments = await paymentTotals(period, ex);
  const ledgerRevenue = await netRevenueMicros(period.start, period.end, ex);

  const billedNet = toMicros(totals.subtotal);
  const billedTotal = toMicros(totals.total);
  const netRevenue = billedNet - credits.net;

  let logoChurn = 0;
  let revenueChurn = 0;
  if (previous !== null) {
    const before = await companiesInvoiced(previous, ex);
    const now = await companiesInvoiced(period, ex);
    const lost = [...before].filter((uuid) => !now.has(uuid));
    logoChurn = rate(lost.length, before.size);
    const previousNet = toMicros((await invoiceTotals(previous, ex)).subtotal);
    revenueChurn = rate(await netRevenueForCompanies(previous, lost, ex), previousNet);
  }

  return {
    period,
    currency,
    billed_net_micros: billedNet,
    billed_total_micros: billedTotal,
    tax_micros: toMicros(totals.tax),
    credits_net_micros: credits.net,
    net_revenue_micros: netRevenue,
    ledger_revenue_micros: ledgerRevenue,
    collected_micros: payments.collected,
    collected_vs_billed_rate: rate(payments.collected, billedTotal),
    mrr_micros: mrr,
    arr_micros: mrr * 12,
    arpu_micros: companies === 0 ? 0 : Math.round(mrr / companies),
    paying_companies: companies,
    invoices_issued: Number(totals.invoices),
    logo_churn_rate: logoChurn,
    revenue_churn_rate: revenueChurn,
    failed_payment_count: payments.failedCount,
    failed_payment_micros: payments.failedMicros,
    failed_payment_rate_by_count: rate(payments.failedCount, payments.total),
    failed_payment_rate_by_value: rate(payments.failedMicros, payments.collected + payments.failedMicros),
    formulas: FORMULAS,
  };
}

// ------------------------------------------------------------ three paths

export interface ThreePaths {
  period: Period;
  path_a_invoice_totals_micros: number;
  path_b_revenue_metric_micros: number;
  path_c_ledger_revenue_micros: number;
  agree: boolean;
  spread_micros: number;
  credit_notes_net_micros: number;
  note: string;
}

/**
 * Pack W4.2. The sum of invoice net totals, the revenue metric and the ledger's
 * revenue account must be one number. A credit note has to move all three.
 */
export async function threePaths(period: Period, ex: Executor = control()): Promise<ThreePaths> {
  const totals = await invoiceTotals(period, ex);
  const credits = await creditTotals(period, ex);
  const pathA = toMicros(totals.subtotal) - credits.net;
  const metrics = await revenueMetrics(period, null, 'USD', ex);
  const pathB = metrics.net_revenue_micros;
  const pathC = await netRevenueMicros(period.start, period.end, ex);

  const spread = Math.max(pathA, pathB, pathC) - Math.min(pathA, pathB, pathC);
  return {
    period,
    path_a_invoice_totals_micros: pathA,
    path_b_revenue_metric_micros: pathB,
    path_c_ledger_revenue_micros: pathC,
    agree: spread === 0,
    spread_micros: spread,
    credit_notes_net_micros: credits.net,
    note: 'Three paths, one number. Invoice totals less credit notes, the revenue metric, and the ledger revenue account.',
  };
}

// ---------------------------------------------------------------- ageing

export interface AgeingBucket {
  bucket: string;
  invoices: number;
  amount_due_micros: number;
}

export async function ageing(asOf: Date, ex: Executor = control()): Promise<AgeingBucket[]> {
  const found = await rows<Row & { bucket: string; invoices: number; due: string | number | null }>(
    ex,
    `SELECT CASE
              WHEN due_at >= ? THEN 'current'
              WHEN DATEDIFF(?, due_at) <= 30 THEN '1-30'
              WHEN DATEDIFF(?, due_at) <= 60 THEN '31-60'
              WHEN DATEDIFF(?, due_at) <= 90 THEN '61-90'
              ELSE '90+'
            END AS bucket,
            COUNT(*) AS invoices,
            COALESCE(SUM(amount_due_micros), 0) AS due
       FROM invoice
      WHERE status IN ('issued','partially_paid') AND amount_due_micros > 0
      GROUP BY bucket`,
    [asOf, asOf, asOf, asOf],
  );
  const order = ['current', '1-30', '31-60', '61-90', '90+'];
  return order.map((bucket) => {
    const hit = found.find((r) => r.bucket === bucket);
    return {
      bucket,
      invoices: Number(hit?.invoices ?? 0),
      amount_due_micros: toMicros(hit?.due ?? 0),
    };
  });
}

// ----------------------------------------------------------- the legacy view

export interface LegacyRevenue {
  period: Period;
  source: 'billings';
  labelled: string;
  by_status: { status: string; bills: number; micros: number }[];
  billed_micros: number;
  collected_micros: number;
  failed_micros: number;
  failed_rate_by_value: number;
  plan_payment_failures: number;
  note: string;
}

/**
 * The honest answer to the dashboard tile. Aggregates only, no personal data:
 * counts and sums from `billings`, which is all the platform had before there
 * were invoices.
 */
export async function legacyRevenue(period: Period, ex: Executor = main()): Promise<LegacyRevenue> {
  const found = await rows<Row & { status: string; bills: number; amount: string | number | null }>(
    ex,
    `SELECT status, COUNT(*) AS bills, COALESCE(SUM(total_amount), 0) AS amount
       FROM billings
      WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY status`,
    [period.start, period.end],
  );

  const byStatus = found.map((r) => ({
    status: r.status,
    bills: Number(r.bills),
    micros: decimalToMicros(r.amount),
  }));
  const pick = (status: string): number =>
    byStatus.find((r) => r.status === status)?.micros ?? 0;

  const billed = byStatus.reduce((a, r) => a + r.micros, 0);
  const collected = pick('Completed');
  const failed = pick('Failed');

  const planFailures = await one<Row & { c: number }>(
    ex,
    `SELECT COUNT(*) AS c FROM billings
      WHERE status = 'Failed' AND type = 'Plan Payment'
        AND created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)`,
    [period.start, period.end],
  );

  return {
    period,
    source: 'billings',
    labelled: 'LEGACY: computed from individual charges, not from invoices. Invoices did not exist in this period.',
    by_status: byStatus,
    billed_micros: billed,
    collected_micros: collected,
    failed_micros: failed,
    failed_rate_by_value: rate(failed, billed),
    plan_payment_failures: Number(planFailures?.c ?? 0),
    note:
      'This is what the executive dashboard tile should have been saying. Billed is every charge row raised in the period; ' +
      'collected is the Completed ones; failed is the Failed ones. Aggregates only, no customer detail.',
  };
}
