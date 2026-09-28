// The invoice object (pack E2). Build a draft, issue it, void it.
//
// What a draft is built from, and deliberately not built from:
//   subscription  <- the PriceSource (legacy: companies + plans.cost)
//   addon         <- company_addons active during the period
//   did_rental    <- did_numbers held during the period
//   usage         <- usage_meter rows the meter says were CHARGED
//   adjustment    <- added by hand, never generated
// One-off charges already recorded in `billings` are NOT re-billed here. That
// would double count against the recurring lines above. It is an owner decision
// and it is written down in HANDOVER-PA7.md.

import { randomUUID } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, type Executor, type Row } from '../../db/query';
import { ACCOUNTS, postJournal } from './ledger';
import { MICROS_PER_UNIT, ROUNDING_NOTE, decimalToMicros, normaliseCurrency, toMicros } from './money';
import { allocateNumber } from './numbering';
import { addDays, daysInPeriod, type Period } from './period';
import { priceSource } from './price-source';
import { roundingRuleFor } from './rounding';
// Imported for its side effect: it installs the subscription-first price source.
import './subscription-price-source';
import { applyTax, taxCalculator, type TaxResult } from './tax';

export type InvoiceStatus =
  | 'draft'
  | 'issued'
  | 'paid'
  | 'partially_paid'
  | 'void'
  | 'uncollectible';

export type LineKind = 'subscription' | 'usage' | 'addon' | 'did_rental' | 'adjustment' | 'credit';

export interface InvoiceRow extends Row {
  uuid: string;
  invoice_number: string | null;
  company_uuid: string;
  organisation_uuid: string;
  period_start: Date;
  period_end: Date;
  status: InvoiceStatus;
  currency: string;
  subtotal_micros: number | string;
  tax_micros: number | string;
  total_micros: number | string;
  amount_due_micros: number | string;
  paid_micros: number | string;
  credited_micros: number | string;
  tax_mode: string;
  tax_note: string | null;
  tax_breakdown: unknown;
  rounding_note: string | null;
  issued_at: Date | null;
  due_at: Date | null;
  voided_at: Date | null;
  void_reason: string | null;
  run_uuid: string | null;
}

export interface DraftLine {
  kind: LineKind;
  description: string;
  quantity: number;
  unit: string;
  unitPriceMicros: number;
  amountMicros: number;
  sourceKind: string;
  sourceRef: string;
  sourceDetail: Record<string, unknown>;
}

export interface BuildOptions {
  /** usage_meter runs in report mode today. Off by default, so nothing is billed by surprise. */
  includeReportModeUsage?: boolean;
  currency?: string;
}

export interface BuildResult {
  invoiceUuid: string | null;
  skipped: boolean;
  skipReason: string | null;
  lineCount: number;
  totalMicros: number;
}

export const DEFAULT_DUE_DAYS = 14;

export function dueDays(): number {
  const raw = process.env['INVOICE_DUE_DAYS'];
  const n = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : DEFAULT_DUE_DAYS;
}

interface CompanyRow extends Row {
  uuid: string;
  name: string;
  website_uuid: string | null;
  deleted_at: Date | null;
}

export async function companyForInvoice(
  companyUuid: string,
  ex: Executor = main(),
): Promise<CompanyRow | null> {
  return one<CompanyRow>(
    ex,
    'SELECT uuid, name, website_uuid, deleted_at FROM companies WHERE uuid = ?',
    [companyUuid],
  );
}

// ---------------------------------------------------------------- line sources

interface AddonRow extends Row {
  uuid: string;
  name: string;
  qty: number;
  unit_price: string | number;
  per: string | null;
}

async function addonLines(companyUuid: string, period: Period, ex: Executor): Promise<DraftLine[]> {
  const found = await rows<AddonRow>(
    ex,
    `SELECT uuid, name, qty, unit_price, per
       FROM company_addons
      WHERE company_uuid = ?
        AND status = 'ACTIVE'
        AND (starts_at IS NULL OR starts_at <= ?)
        AND (ends_at IS NULL OR ends_at >= ?)
      ORDER BY name`,
    [companyUuid, period.end, period.start],
  );
  return found.map((a) => {
    const qty = Math.max(1, Number(a.qty ?? 1));
    const unitPriceMicros = decimalToMicros(a.unit_price);
    return {
      kind: 'addon' as const,
      description: `${a.name} add-on, ${qty} × ${a.per ?? 'unit'}`,
      quantity: qty,
      unit: a.per ?? 'unit',
      unitPriceMicros,
      amountMicros: unitPriceMicros * qty,
      sourceKind: 'company_addons',
      sourceRef: a.uuid,
      sourceDetail: { addon_uuid: a.uuid, qty, per: a.per },
    };
  });
}

interface DidRow extends Row {
  uuid: string;
  did_number: string | null;
  monthly_cost: string | number;
  did_country: string | null;
}

async function didLines(companyUuid: string, period: Period, ex: Executor): Promise<DraftLine[]> {
  const found = await rows<DidRow>(
    ex,
    `SELECT uuid, did_number, monthly_cost, did_country
       FROM did_numbers
      WHERE company_uuid = ?
        AND status = 'A'
        AND deleted_at IS NULL
        AND monthly_cost > 0
        AND (buy_date IS NULL OR buy_date <= ?)
      ORDER BY did_number`,
    [companyUuid, period.end],
  );
  return found.map((d) => {
    const unitPriceMicros = decimalToMicros(d.monthly_cost);
    return {
      kind: 'did_rental' as const,
      description: `Number rental ${d.did_number ?? d.uuid}${d.did_country ? ` (${d.did_country})` : ''}`,
      quantity: 1,
      unit: 'number',
      unitPriceMicros,
      amountMicros: unitPriceMicros,
      sourceKind: 'did_numbers',
      sourceRef: d.uuid,
      sourceDetail: { did_uuid: d.uuid, did_number: d.did_number, period_days: daysInPeriod(period) },
    };
  });
}

interface UsageRow extends Row {
  service: string | null;
  klass: string;
  call_count: number;
  units: string | number | null;
  minutes: string | number | null;
  charge: string | number | null;
}

/**
 * Usage comes from usage_meter, aggregated. No join to companies: the two
 * columns have different collations (measured on 181, 21 Sep) and a join
 * without COLLATE fails. Filtering on company_uuid with a parameter avoids it.
 */
async function usageLines(
  companyUuid: string,
  period: Period,
  includeReportMode: boolean,
  ex: Executor,
): Promise<{ lines: DraftLine[]; excludedMicros: number; excludedRows: number }> {
  const hasService = await columnExists('usage_meter', 'service', ex);
  const serviceExpr = hasService ? "COALESCE(service, 'CALL')" : "'CALL'";
  const unitsExpr = hasService ? 'SUM(COALESCE(units, minutes))' : 'SUM(minutes)';

  const found = await rows<UsageRow>(
    ex,
    `SELECT ${serviceExpr} AS service, klass,
            COUNT(*) AS call_count,
            ${unitsExpr} AS units,
            SUM(minutes) AS minutes,
            SUM(COALESCE(would_charge, 0)) AS charge,
            mode
       FROM usage_meter
      WHERE company_uuid = ?
        AND start_stamp >= ?
        AND start_stamp < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY ${serviceExpr}, klass, mode
      HAVING SUM(COALESCE(would_charge, 0)) > 0
      ORDER BY service, klass`,
    [companyUuid, period.start, period.end],
  );

  const lines: DraftLine[] = [];
  let excludedMicros = 0;
  let excludedRows = 0;
  // Contract 3.7: the rounding rule the line was billed under is printed on the
  // invoice, from PA-6's card version, where the line can be traced to one.
  const roundingBy = new Map<string, Awaited<ReturnType<typeof roundingRuleFor>>>();

  for (const u of found) {
    const mode = String((u as unknown as { mode: string }).mode ?? 'report');
    const amountMicros = decimalToMicros(u.charge);
    if (mode !== 'charged' && !includeReportMode) {
      excludedMicros += amountMicros;
      excludedRows += Number(u.call_count);
      continue;
    }
    const units = Number(u.units ?? 0);
    const unit = u.service === 'SMS' || u.service === 'MMS' ? 'segment' : u.service === 'FAX' ? 'page' : 'minute';
    const service = String(u.service ?? 'CALL');
    let rounding = roundingBy.get(service);
    if (rounding === undefined) {
      rounding = await roundingRuleFor(companyUuid, service);
      roundingBy.set(service, rounding);
    }
    lines.push({
      kind: 'usage',
      description:
        `${u.service ?? 'CALL'} ${u.klass.replace(/_/g, ' ')}: ${Number(u.call_count)} events, ${units.toFixed(2)} ${unit}s` +
        (mode === 'charged' ? '' : ' (metered in report mode)'),
      quantity: units,
      unit,
      unitPriceMicros: units > 0 ? Math.round(amountMicros / units) : 0,
      amountMicros,
      sourceKind: 'usage_meter',
      sourceRef: `${u.service ?? 'CALL'}:${u.klass}:${period.start}:${period.end}`,
      sourceDetail: {
        service: u.service,
        klass: u.klass,
        events: Number(u.call_count),
        units,
        meter_mode: mode,
        aggregate_of: 'usage_meter rows in the period for this company',
        rounding_rule: rounding,
      },
    });
  }

  return { lines, excludedMicros, excludedRows };
}

const columnCache = new Map<string, boolean>();

export async function columnExists(table: string, column: string, ex: Executor): Promise<boolean> {
  const key = `${table}.${column}`;
  const cached = columnCache.get(key);
  if (cached !== undefined) return cached;
  const found = await one<Row & { c: number }>(
    ex,
    `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  const exists = Number(found?.c ?? 0) > 0;
  columnCache.set(key, exists);
  return exists;
}

export function resetColumnCacheForTests(): void {
  columnCache.clear();
}

// ------------------------------------------------------------------ the build

export interface DraftPlan {
  lines: DraftLine[];
  currency: string;
  tax: TaxResult;
  excludedUsageMicros: number;
  excludedUsageRows: number;
}

/** Everything the draft needs, read from the main database. No writes here. */
export async function planDraft(
  companyUuid: string,
  organisationUuid: string,
  period: Period,
  options: BuildOptions,
  mainEx: Executor = main(),
): Promise<DraftPlan> {
  const currency = normaliseCurrency(options.currency ?? 'USD');
  const lines: DraftLine[] = [];

  const subscription = await priceSource(mainEx).subscriptionFor(companyUuid, period);
  if (subscription !== null) {
    lines.push({
      kind: 'subscription',
      description: subscription.description,
      quantity: subscription.quantity,
      unit: subscription.unit,
      unitPriceMicros: subscription.unitPriceMicros,
      amountMicros: subscription.amountMicros,
      sourceKind: subscription.sourceKind,
      sourceRef: subscription.sourceRef,
      sourceDetail: subscription.sourceDetail,
    });
  }

  lines.push(...(await addonLines(companyUuid, period, mainEx)));
  lines.push(...(await didLines(companyUuid, period, mainEx)));

  const usage = await usageLines(
    companyUuid,
    period,
    options.includeReportModeUsage === true,
    mainEx,
  );
  lines.push(...usage.lines);

  const tax = await taxCalculator(mainEx).rateFor({
    companyUuid,
    organisationUuid,
    currency,
    periodEnd: period.end,
  });

  return {
    lines,
    currency,
    tax,
    excludedUsageMicros: usage.excludedMicros,
    excludedUsageRows: usage.excludedRows,
  };
}

/**
 * Writes one draft. Must be called inside a transaction: the invoice, its lines
 * and the run's step state are one atomic unit, which is what makes a kill
 * mid-company leave nothing behind (pack F1).
 */
export async function writeDraft(
  conn: PoolConnection,
  input: {
    companyUuid: string;
    organisationUuid: string;
    period: Period;
    runUuid: string | null;
    createdBy: string | null;
    plan: DraftPlan;
  },
): Promise<{ invoiceUuid: string; subtotalMicros: number; taxMicros: number; totalMicros: number }> {
  const { plan } = input;
  const tax = applyTax(
    plan.lines.map((l) => ({ amountMicros: l.amountMicros, description: l.description })),
    plan.tax.rateBasisPoints,
  );
  const subtotal = plan.lines.reduce((a, l) => a + l.amountMicros, 0);
  const total = subtotal + tax.totalMicros;
  const invoiceUuid = randomUUID();

  const breakdown = {
    mode: plan.tax.mode,
    rate_basis_points: plan.tax.rateBasisPoints,
    rate_percent: (plan.tax.rateBasisPoints / 100).toFixed(2),
    configured: plan.tax.configured,
    source: plan.tax.source,
    source_ref: plan.tax.sourceRef,
    tax_micros: tax.totalMicros,
    excluded_report_mode_usage_micros: plan.excludedUsageMicros,
    excluded_report_mode_usage_rows: plan.excludedUsageRows,
  };

  await exec(
    conn,
    `INSERT INTO invoice
       (uuid, company_uuid, organisation_uuid, period_start, period_end, status, currency,
        subtotal_micros, tax_micros, total_micros, amount_due_micros,
        tax_mode, tax_note, tax_breakdown, rounding_note, run_uuid, created_by)
     VALUES (?,?,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?,?)`,
    [
      invoiceUuid,
      input.companyUuid,
      input.organisationUuid,
      input.period.start,
      input.period.end,
      plan.currency,
      subtotal,
      tax.totalMicros,
      total,
      total,
      plan.tax.mode,
      plan.tax.note,
      JSON.stringify(breakdown),
      ROUNDING_NOTE,
      input.runUuid,
      input.createdBy,
    ],
  );

  let lineNo = 0;
  for (const line of plan.lines) {
    lineNo += 1;
    await exec(
      conn,
      `INSERT INTO invoice_line
         (uuid, invoice_uuid, line_no, kind, description, quantity, unit,
          unit_price_micros, amount_micros, tax_rate_bp, tax_micros,
          source_kind, source_ref, source_detail)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        randomUUID(),
        invoiceUuid,
        lineNo,
        line.kind,
        line.description.slice(0, 255),
        line.quantity,
        line.unit,
        line.unitPriceMicros,
        line.amountMicros,
        plan.tax.rateBasisPoints,
        tax.perLine[lineNo - 1] ?? 0,
        line.sourceKind,
        line.sourceRef.slice(0, 190),
        JSON.stringify(line.sourceDetail),
      ],
    );
  }

  return { invoiceUuid, subtotalMicros: subtotal, taxMicros: tax.totalMicros, totalMicros: total };
}

// --------------------------------------------------------------- the lifecycle

export async function findInvoice(uuid: string, ex: Executor = control()): Promise<InvoiceRow | null> {
  return one<InvoiceRow>(ex, 'SELECT * FROM invoice WHERE uuid = ?', [uuid]);
}

export interface IssueResult {
  invoiceUuid: string;
  invoiceNumber: string;
  issuedAt: Date;
  dueAt: Date;
  journalUuid: string;
  alreadyIssued: boolean;
}

/**
 * Issues a draft: allocates the number, stamps the dates and posts
 * DR receivable / CR revenue + CR tax payable. Issuing twice is refused.
 */
export async function issueInvoice(
  conn: PoolConnection,
  invoiceUuid: string,
  actorUuid: string | null,
  now: Date = new Date(),
): Promise<IssueResult> {
  const invoice = await one<InvoiceRow>(
    conn,
    'SELECT * FROM invoice WHERE uuid = ? FOR UPDATE',
    [invoiceUuid],
  );
  if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
  if (invoice.status !== 'draft') {
    throw ApiError.conflict(
      'INVOICE_NOT_DRAFT',
      `This invoice is ${invoice.status}. Only a draft can be issued.`,
    );
  }

  const total = toMicros(invoice.total_micros);
  if (total <= 0) {
    throw ApiError.conflict('INVOICE_EMPTY', 'An invoice with nothing on it is not issued.');
  }

  const allocated = await allocateNumber(conn, invoice.organisation_uuid, now, 'invoice');
  const dueAt = new Date(`${addDays(now.toISOString().slice(0, 10), dueDays())}T23:59:59Z`);

  await exec(
    conn,
    `UPDATE invoice
        SET status = 'issued', invoice_number = ?, issued_at = ?, due_at = ?, amount_due_micros = ?
      WHERE uuid = ? AND status = 'draft'`,
    [allocated.number, now, dueAt, total, invoiceUuid],
  );

  const subtotal = toMicros(invoice.subtotal_micros);
  const tax = toMicros(invoice.tax_micros);
  const journal = await postJournal(conn, {
    idempotencyKey: `invoice:issue:${invoiceUuid}`,
    kind: 'invoice_issue',
    postedAt: now,
    currency: invoice.currency,
    companyUuid: invoice.company_uuid,
    organisationUuid: invoice.organisation_uuid,
    refType: 'invoice',
    refUuid: invoiceUuid,
    createdBy: actorUuid,
    lines: [
      { account: ACCOUNTS.receivable, side: 'debit', amountMicros: total, memo: allocated.number },
      { account: ACCOUNTS.revenue, side: 'credit', amountMicros: subtotal, memo: allocated.number },
      { account: ACCOUNTS.taxPayable, side: 'credit', amountMicros: tax, memo: allocated.number },
    ],
  });

  return {
    invoiceUuid,
    invoiceNumber: allocated.number,
    issuedAt: now,
    dueAt,
    journalUuid: journal.journalUuid,
    alreadyIssued: false,
  };
}

export interface VoidResult {
  invoiceUuid: string;
  invoiceNumber: string | null;
  journalUuid: string;
}

/**
 * Voids an issued invoice. The row stays, the number stays, and the issue
 * journal is reversed by a second journal. Nothing is deleted, ever.
 */
export async function voidInvoice(
  conn: PoolConnection,
  invoiceUuid: string,
  input: { reason: string; approvalUuid: string | null; actorUuid: string | null; now?: Date },
): Promise<VoidResult> {
  const now = input.now ?? new Date();
  const invoice = await one<InvoiceRow>(
    conn,
    'SELECT * FROM invoice WHERE uuid = ? FOR UPDATE',
    [invoiceUuid],
  );
  if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
  if (invoice.status === 'void') {
    throw ApiError.conflict('INVOICE_ALREADY_VOID', 'This invoice is already void.');
  }
  if (invoice.status === 'draft') {
    throw ApiError.conflict(
      'INVOICE_IS_DRAFT',
      'A draft has no number and nothing posted. Delete it or leave it; there is nothing to void.',
    );
  }
  if (toMicros(invoice.paid_micros) > 0) {
    throw ApiError.conflict(
      'INVOICE_HAS_PAYMENT',
      'This invoice has been paid against. Refund or credit it instead of voiding it.',
    );
  }

  const total = toMicros(invoice.total_micros);
  const subtotal = toMicros(invoice.subtotal_micros);
  const tax = toMicros(invoice.tax_micros);

  await exec(
    conn,
    `UPDATE invoice
        SET status = 'void', voided_at = ?, void_reason = ?, void_approval_uuid = ?, amount_due_micros = 0
      WHERE uuid = ?`,
    [now, input.reason.slice(0, 500), input.approvalUuid, invoiceUuid],
  );

  const journal = await postJournal(conn, {
    idempotencyKey: `invoice:void:${invoiceUuid}`,
    kind: 'invoice_void',
    postedAt: now,
    currency: invoice.currency,
    companyUuid: invoice.company_uuid,
    organisationUuid: invoice.organisation_uuid,
    refType: 'invoice',
    refUuid: invoiceUuid,
    createdBy: input.actorUuid,
    lines: [
      { account: ACCOUNTS.revenue, side: 'debit', amountMicros: subtotal, memo: 'void' },
      { account: ACCOUNTS.taxPayable, side: 'debit', amountMicros: tax, memo: 'void' },
      { account: ACCOUNTS.receivable, side: 'credit', amountMicros: total, memo: 'void' },
    ],
  });

  return {
    invoiceUuid,
    invoiceNumber: invoice.invoice_number,
    journalUuid: journal.journalUuid,
  };
}

/** Recomputes status and amount due from what has been paid and credited. */
export async function refreshSettlement(conn: PoolConnection, invoiceUuid: string): Promise<void> {
  const invoice = await one<InvoiceRow>(conn, 'SELECT * FROM invoice WHERE uuid = ? FOR UPDATE', [
    invoiceUuid,
  ]);
  if (invoice === null) return;
  if (invoice.status === 'void' || invoice.status === 'draft') return;

  const total = toMicros(invoice.total_micros);
  const paid = toMicros(invoice.paid_micros);
  const credited = toMicros(invoice.credited_micros);
  const due = Math.max(0, total - paid - credited);

  let status: InvoiceStatus = invoice.status;
  if (invoice.status !== 'uncollectible') {
    if (due === 0) status = 'paid';
    else if (paid + credited > 0) status = 'partially_paid';
    else status = 'issued';
  }

  await exec(conn, 'UPDATE invoice SET amount_due_micros = ?, status = ? WHERE uuid = ?', [
    due,
    status,
    invoiceUuid,
  ]);
}

export function invoiceView(row: InvoiceRow): Record<string, unknown> {
  return {
    uuid: row.uuid,
    invoice_number: row.invoice_number,
    company_uuid: row.company_uuid,
    organisation_uuid: row.organisation_uuid,
    period_start: row.period_start,
    period_end: row.period_end,
    status: row.status,
    currency: row.currency,
    subtotal_micros: toMicros(row.subtotal_micros),
    tax_micros: toMicros(row.tax_micros),
    total_micros: toMicros(row.total_micros),
    amount_due_micros: toMicros(row.amount_due_micros),
    paid_micros: toMicros(row.paid_micros),
    credited_micros: toMicros(row.credited_micros),
    micros_per_unit: MICROS_PER_UNIT,
    tax_mode: row.tax_mode,
    tax_note: row.tax_note,
    tax_breakdown: row.tax_breakdown,
    rounding_note: row.rounding_note,
    issued_at: row.issued_at,
    due_at: row.due_at,
    voided_at: row.voided_at,
    void_reason: row.void_reason,
    run_uuid: row.run_uuid,
  };
}
