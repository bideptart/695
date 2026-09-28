// Payments (pack E3, defect D-4).
//
// Every attempt carries an idempotency key with a UNIQUE index on it. A replay
// finds the first attempt and returns it; it does not charge again. That is the
// whole of defect D-4, which is the auto-recharge that fired three times in nine
// minutes for one company on 28 July.

import { randomUUID } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, transaction, type Executor, type Row } from '../../db/query';
import { reverseForPayment } from '../dunning/service';
import { ACCOUNTS, postJournal } from '../invoices/ledger';
import { decimalToMicros, toMicros } from '../invoices/money';
import { findInvoice, refreshSettlement, type InvoiceRow } from '../invoices/service';
import { paymentProvider, type FailureCategory } from './provider';

export interface AttemptRow extends Row {
  uuid: string;
  company_uuid: string;
  invoice_uuid: string | null;
  amount_micros: number | string;
  currency: string;
  provider: string;
  provider_ref: string | null;
  idempotency_key: string;
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled';
  failure_code: string | null;
  failure_category: FailureCategory | null;
  attempt_no: number;
  retry_of: string | null;
}

export interface AttemptInput {
  companyUuid: string;
  invoiceUuid: string | null;
  amountMicros: number;
  currency: string;
  idempotencyKey: string;
  description: string;
  requestedBy: string | null;
  retryOf?: string | null;
  now?: Date;
}

export interface AttemptResult {
  attempt: AttemptRow;
  replayed: boolean;
  journalUuid: string | null;
}

/**
 * Charges once for an idempotency key. Calling this again with the same key
 * returns the first attempt untouched, whatever its outcome was.
 */
export async function attemptPayment(input: AttemptInput): Promise<AttemptResult> {
  const now = input.now ?? new Date();

  const existing = await one<AttemptRow>(
    control(),
    'SELECT * FROM payment_attempt WHERE idempotency_key = ?',
    [input.idempotencyKey],
  );
  if (existing !== null) {
    return { attempt: existing, replayed: true, journalUuid: null };
  }

  if (input.amountMicros <= 0) {
    throw ApiError.badRequest('AMOUNT_NOT_POSITIVE', 'A payment is for a positive amount.');
  }

  const attemptUuid = randomUUID();
  const attemptNo = input.retryOf == null ? 1 : await nextAttemptNo(input.retryOf);

  try {
    await exec(
      control(),
      `INSERT INTO payment_attempt
         (uuid, company_uuid, invoice_uuid, amount_micros, currency, provider, idempotency_key,
          status, attempt_no, retry_of, requested_by)
       VALUES (?,?,?,?,?,?,?, 'pending', ?,?,?)`,
      [
        attemptUuid,
        input.companyUuid,
        input.invoiceUuid,
        Math.trunc(input.amountMicros),
        input.currency,
        paymentProvider().name,
        input.idempotencyKey,
        attemptNo,
        input.retryOf ?? null,
        input.requestedBy,
      ],
    );
  } catch (err) {
    // Two requests raced on the same key. The UNIQUE index decided; read it back.
    const raced = await one<AttemptRow>(
      control(),
      'SELECT * FROM payment_attempt WHERE idempotency_key = ?',
      [input.idempotencyKey],
    );
    if (raced !== null) return { attempt: raced, replayed: true, journalUuid: null };
    throw err;
  }

  const result = await paymentProvider().charge({
    idempotencyKey: input.idempotencyKey,
    companyUuid: input.companyUuid,
    amountMicros: input.amountMicros,
    currency: input.currency,
    description: input.description,
  });

  let journalUuid: string | null = null;

  await transaction(control(), async (conn) => {
    await exec(
      conn,
      `UPDATE payment_attempt
          SET status = ?, provider_ref = ?, failure_code = ?, failure_category = ?,
              result_detail = ?, completed_at = ?
        WHERE uuid = ?`,
      [
        result.ok ? 'succeeded' : 'failed',
        result.providerRef,
        result.failureCode,
        result.failureCategory,
        JSON.stringify(result.detail),
        now,
        attemptUuid,
      ],
    );

    if (result.ok) {
      journalUuid = await settleInvoice(conn, {
        attemptUuid,
        invoiceUuid: input.invoiceUuid,
        companyUuid: input.companyUuid,
        amountMicros: input.amountMicros,
        currency: input.currency,
        actorUuid: input.requestedBy,
        now,
      });
    }
  });

  // The ladder is reversed only once the money is actually committed.
  if (result.ok && input.invoiceUuid !== null) {
    const settled = await findInvoice(input.invoiceUuid);
    if (settled !== null && settled.status === 'paid') {
      await reverseForPayment(input.invoiceUuid, 'payment received', now);
    }
  }

  const attempt = await one<AttemptRow>(control(), 'SELECT * FROM payment_attempt WHERE uuid = ?', [
    attemptUuid,
  ]);
  if (attempt === null) throw new Error('The payment attempt vanished after it was written.');
  return { attempt, replayed: false, journalUuid };
}

/** Posts DR cash / CR receivable and moves the invoice on. */
export async function settleInvoice(
  conn: PoolConnection,
  input: {
    attemptUuid: string;
    invoiceUuid: string | null;
    companyUuid: string;
    amountMicros: number;
    currency: string;
    actorUuid: string | null;
    now: Date;
  },
): Promise<string | null> {
  const journal = await postJournal(conn, {
    idempotencyKey: `payment:${input.attemptUuid}`,
    kind: 'payment_received',
    postedAt: input.now,
    currency: input.currency,
    companyUuid: input.companyUuid,
    organisationUuid: null,
    refType: 'payment',
    refUuid: input.attemptUuid,
    createdBy: input.actorUuid,
    lines: [
      { account: ACCOUNTS.cash, side: 'debit', amountMicros: input.amountMicros, memo: 'payment' },
      {
        account: ACCOUNTS.receivable,
        side: 'credit',
        amountMicros: input.amountMicros,
        memo: 'payment',
      },
    ],
  });

  if (input.invoiceUuid !== null) {
    await exec(conn, 'UPDATE invoice SET paid_micros = paid_micros + ? WHERE uuid = ?', [
      Math.trunc(input.amountMicros),
      input.invoiceUuid,
    ]);
    await refreshSettlement(conn, input.invoiceUuid);
  }

  return journal.journalUuid;
}

async function nextAttemptNo(retryOf: string): Promise<number> {
  const found = await one<Row & { n: number }>(
    control(),
    'SELECT COALESCE(MAX(attempt_no), 0) + 1 AS n FROM payment_attempt WHERE uuid = ? OR retry_of = ?',
    [retryOf, retryOf],
  );
  return Number(found?.n ?? 1);
}

/** What an invoice still owes, for a retry that does not name an amount. */
export async function outstandingFor(invoice: InvoiceRow): Promise<number> {
  return (
    toMicros(invoice.total_micros) -
    toMicros(invoice.paid_micros) -
    toMicros(invoice.credited_micros)
  );
}

export async function invoiceForRetry(invoiceUuid: string): Promise<InvoiceRow> {
  const invoice = await findInvoice(invoiceUuid);
  if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
  if (invoice.status === 'draft' || invoice.status === 'void') {
    throw ApiError.conflict(
      'INVOICE_NOT_PAYABLE',
      `An invoice that is ${invoice.status} cannot be paid.`,
    );
  }
  return invoice;
}

// ------------------------------------------------------------- reconciliation

export interface ReconcileInput {
  from: string;
  to: string;
  dryRun: boolean;
  createdBy: string | null;
  limit?: number;
}

export interface ReconcileReport {
  run_uuid: string;
  source: 'billings';
  dry_run: boolean;
  window_from: string;
  window_to: string;
  rows_read: number;
  rows_matched: number;
  rows_unmatched: number;
  rows_applied: number;
  by_status: { status: string; rows: number; micros: number }[];
  webhook_rows_in_window: number | null;
  note: string;
}

interface LegacyBillingRow extends Row {
  uuid: string;
  company_uuid: string | null;
  status: string;
  type: string | null;
  total_amount: string | number | null;
  created_at: Date;
}

/**
 * Reads what default-api already wrote and reports what platform-api does not
 * know about. The live webhook stays where it is; this only ever reads it.
 * Dry run is the default and is what the console should call.
 */
export async function reconcile(input: ReconcileInput): Promise<ReconcileReport> {
  const runUuid = randomUUID();
  const limit = Math.min(5000, input.limit ?? 2000);

  const legacy = await rows<LegacyBillingRow>(
    main(),
    `SELECT uuid, company_uuid, status, type, total_amount, created_at
       FROM billings
      WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)
      ORDER BY created_at
      LIMIT ?`,
    [input.from, input.to, limit],
  );

  const byStatus = new Map<string, { rows: number; micros: number }>();
  for (const row of legacy) {
    const bucket = byStatus.get(row.status) ?? { rows: 0, micros: 0 };
    bucket.rows += 1;
    bucket.micros += decimalToMicros(row.total_amount);
    byStatus.set(row.status, bucket);
  }

  const completed = legacy.filter((r) => r.status === 'Completed' && r.company_uuid !== null);
  let matched = 0;
  let applied = 0;

  for (const row of completed) {
    const key = `legacy:billing:${row.uuid}`;
    const known = await one<Row & { uuid: string }>(
      control(),
      'SELECT uuid FROM payment_attempt WHERE idempotency_key = ?',
      [key],
    );
    if (known !== null) {
      matched += 1;
      continue;
    }
    if (input.dryRun) continue;

    await exec(
      control(),
      `INSERT INTO payment_attempt
         (uuid, company_uuid, invoice_uuid, legacy_billing_uuid, amount_micros, currency,
          provider, provider_ref, idempotency_key, status, requested_by, result_detail, completed_at)
       VALUES (?,?,NULL,?,?,'USD','legacy',NULL,?, 'succeeded', ?, ?, ?)`,
      [
        randomUUID(),
        row.company_uuid,
        row.uuid,
        decimalToMicros(row.total_amount),
        key,
        input.createdBy,
        JSON.stringify({ source: 'billings', legacy_type: row.type }),
        row.created_at,
      ],
    );
    applied += 1;
  }

  const webhookRows = await countWebhooks(input.from, input.to);

  const report: ReconcileReport = {
    run_uuid: runUuid,
    source: 'billings',
    dry_run: input.dryRun,
    window_from: input.from,
    window_to: input.to,
    rows_read: legacy.length,
    rows_matched: matched,
    rows_unmatched: completed.length - matched,
    rows_applied: applied,
    by_status: [...byStatus.entries()].map(([status, v]) => ({ status, ...v })),
    webhook_rows_in_window: webhookRows,
    note:
      'Read-only against billings. The live payment webhook stays in default-api; ' +
      'this reads the rows it wrote and records ones platform-api had never seen. ' +
      'It moves no invoice, because legacy billings rows predate invoices and carry no invoice reference.',
  };

  await exec(
    control(),
    `INSERT INTO payment_reconcile_run
       (uuid, source, dry_run, window_from, window_to, rows_read, rows_matched, rows_unmatched,
        rows_applied, report, created_by, finished_at)
     VALUES (?, 'billings', ?, ?, ?, ?,?,?,?,?,?, NOW())`,
    [
      runUuid,
      input.dryRun ? 1 : 0,
      `${input.from} 00:00:00`,
      `${input.to} 23:59:59`,
      legacy.length,
      matched,
      completed.length - matched,
      applied,
      JSON.stringify(report),
      input.createdBy,
    ],
  );

  return report;
}

/** The webhook table's body shape was not readable in this lane, so we count only. */
async function countWebhooks(from: string, to: string, ex: Executor = main()): Promise<number | null> {
  try {
    const found = await one<Row & { c: number }>(
      ex,
      `SELECT COUNT(*) AS c FROM payment_webhooks
        WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)`,
      [from, to],
    );
    return Number(found?.c ?? 0);
  } catch {
    return null;
  }
}
