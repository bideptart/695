// Credits, refunds and write-offs (pack E5).
//
// An issued invoice is never edited. A correction is a credit note: its own
// document, its own number from the same per-organisation sequence, its own
// journal. It lands either against the invoice or in the customer's wallet.
//
// The wallet row and companies.credits move in the SAME transaction, through a
// wallet_transaction row of kind 'credit' with an idempotency key, exactly as
// contract 3.7 and lane PA-4's schema define it. This lane never redefines
// those tables; it only inserts the kinds it is allowed to insert.

import { randomUUID } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { exec, one, type Row } from '../../db/query';
import { mainTable } from '../invoices/cross-db';
import { ACCOUNTS, postJournal } from '../invoices/ledger';
import { toMicros } from '../invoices/money';
import { allocateNumber } from '../invoices/numbering';
import { refreshSettlement, type InvoiceRow } from '../invoices/service';

export interface CreditLineInput {
  description: string;
  amountMicros: number;
  taxMicros?: number;
  sourceInvoiceLineUuid?: string | null;
}

export interface CreditNoteInput {
  companyUuid: string;
  organisationUuid: string;
  invoiceUuid: string | null;
  destination: 'invoice' | 'wallet';
  currency: string;
  reason: string;
  lines: readonly CreditLineInput[];
  approvalUuid: string | null;
  twoPerson: boolean;
  actorUuid: string | null;
  now?: Date;
}

export interface CreditNoteResult {
  credit_note_uuid: string;
  credit_number: string;
  destination: 'invoice' | 'wallet';
  subtotal_micros: number;
  tax_micros: number;
  total_micros: number;
  journal_uuid: string;
  wallet_transaction_key: string | null;
  invoice_uuid: string | null;
}

export async function issueCreditNote(
  conn: PoolConnection,
  input: CreditNoteInput,
): Promise<CreditNoteResult> {
  const now = input.now ?? new Date();
  if (input.lines.length === 0) {
    throw ApiError.badRequest('CREDIT_EMPTY', 'A credit note needs at least one line.');
  }

  const subtotal = input.lines.reduce((a, l) => a + Math.trunc(l.amountMicros), 0);
  const tax = input.lines.reduce((a, l) => a + Math.trunc(l.taxMicros ?? 0), 0);
  const total = subtotal + tax;
  if (total <= 0) {
    throw ApiError.badRequest('CREDIT_NOT_POSITIVE', 'A credit note is for a positive amount.');
  }

  let invoice: InvoiceRow | null = null;
  if (input.destination === 'invoice') {
    if (input.invoiceUuid === null) {
      throw ApiError.badRequest('INVOICE_REQUIRED', 'A credit against an invoice needs the invoice.');
    }
    invoice = await one<InvoiceRow>(conn, 'SELECT * FROM invoice WHERE uuid = ? FOR UPDATE', [
      input.invoiceUuid,
    ]);
    if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
    if (invoice.status === 'draft') {
      throw ApiError.conflict('INVOICE_IS_DRAFT', 'A draft is amended, not credited.');
    }
    if (invoice.status === 'void') {
      throw ApiError.conflict('INVOICE_IS_VOID', 'A void invoice owes nothing to credit.');
    }
    const outstanding =
      toMicros(invoice.total_micros) -
      toMicros(invoice.paid_micros) -
      toMicros(invoice.credited_micros);
    if (total > outstanding) {
      throw ApiError.conflict(
        'CREDIT_EXCEEDS_INVOICE',
        `This credit is larger than the ${outstanding} micros still outstanding on the invoice.`,
      );
    }
  }

  const creditUuid = randomUUID();
  const allocated = await allocateNumber(conn, input.organisationUuid, now, 'credit_note');
  const walletKey =
    input.destination === 'wallet' ? `credit_note:${creditUuid}` : null;

  await exec(
    conn,
    `INSERT INTO credit_note
       (uuid, credit_number, company_uuid, organisation_uuid, invoice_uuid, destination, currency,
        subtotal_micros, tax_micros, total_micros, status, reason, approval_uuid, two_person,
        wallet_idempotency_key, issued_by, issued_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,'issued',?,?,?,?,?,?)`,
    [
      creditUuid,
      allocated.number,
      input.companyUuid,
      input.organisationUuid,
      input.invoiceUuid,
      input.destination,
      input.currency,
      subtotal,
      tax,
      total,
      input.reason.slice(0, 500),
      input.approvalUuid,
      input.twoPerson ? 1 : 0,
      walletKey,
      input.actorUuid,
      now,
    ],
  );

  let lineNo = 0;
  for (const line of input.lines) {
    lineNo += 1;
    await exec(
      conn,
      `INSERT INTO credit_note_line
         (uuid, credit_note_uuid, line_no, description, amount_micros, tax_micros, source_invoice_line_uuid)
       VALUES (?,?,?,?,?,?,?)`,
      [
        randomUUID(),
        creditUuid,
        lineNo,
        line.description.slice(0, 255),
        Math.trunc(line.amountMicros),
        Math.trunc(line.taxMicros ?? 0),
        line.sourceInvoiceLineUuid ?? null,
      ],
    );
  }

  // Revenue is debited directly, not parked in a contra account, so the credit
  // moves the same revenue number the invoice moved. That is the pack's control.
  const creditSide =
    input.destination === 'invoice'
      ? { account: ACCOUNTS.receivable, memo: `credit ${allocated.number}` }
      : { account: ACCOUNTS.walletLiability, memo: `credit ${allocated.number} to wallet` };

  const journal = await postJournal(conn, {
    idempotencyKey: `credit_note:${creditUuid}`,
    kind: 'credit_note',
    postedAt: now,
    currency: input.currency,
    companyUuid: input.companyUuid,
    organisationUuid: input.organisationUuid,
    refType: 'credit_note',
    refUuid: creditUuid,
    createdBy: input.actorUuid,
    lines: [
      { account: ACCOUNTS.revenue, side: 'debit', amountMicros: subtotal, memo: allocated.number },
      { account: ACCOUNTS.taxPayable, side: 'debit', amountMicros: tax, memo: allocated.number },
      { account: creditSide.account, side: 'credit', amountMicros: total, memo: creditSide.memo },
    ],
  });

  if (input.destination === 'invoice' && invoice !== null) {
    await exec(
      conn,
      'UPDATE invoice SET credited_micros = credited_micros + ? WHERE uuid = ?',
      [total, invoice.uuid],
    );
    await refreshSettlement(conn, invoice.uuid);
  } else if (walletKey !== null) {
    await creditWallet(conn, {
      companyUuid: input.companyUuid,
      amountMicros: total,
      currency: input.currency,
      idempotencyKey: walletKey,
      ref: allocated.number,
      reason: input.reason,
      createdBy: input.actorUuid,
    });
  }

  return {
    credit_note_uuid: creditUuid,
    credit_number: allocated.number,
    destination: input.destination,
    subtotal_micros: subtotal,
    tax_micros: tax,
    total_micros: total,
    journal_uuid: journal.journalUuid,
    wallet_transaction_key: walletKey,
    invoice_uuid: input.invoiceUuid,
  };
}

export interface WalletCreditInput {
  companyUuid: string;
  amountMicros: number;
  currency: string;
  idempotencyKey: string;
  ref: string | null;
  reason: string;
  createdBy: string | null;
  kind?: 'credit' | 'adjustment' | 'topup' | 'reversal';
}

/**
 * Inserts one wallet_transaction row and moves companies.credits with it, in
 * the caller's transaction. The table belongs to lane PA-4: its shape, its
 * kinds and its idempotency rule are theirs and are not changed here.
 */
export async function creditWallet(
  conn: PoolConnection,
  input: WalletCreditInput,
): Promise<{ applied: boolean; idempotencyKey: string }> {
  const existing = await one<Row & { id: number }>(
    conn,
    `SELECT id FROM ${mainTable('wallet_transaction')} WHERE idempotency_key = ?`,
    [input.idempotencyKey],
  );
  if (existing !== null) return { applied: false, idempotencyKey: input.idempotencyKey };

  await exec(
    conn,
    `INSERT INTO ${mainTable('wallet_transaction')}
       (company_uuid, kind, amount_micros, currency, idempotency_key, ref, reason, created_by)
     VALUES (?,?,?,?,?,?,?,?)`,
    [
      input.companyUuid,
      input.kind ?? 'credit',
      Math.trunc(input.amountMicros),
      input.currency,
      input.idempotencyKey,
      input.ref,
      input.reason.slice(0, 255),
      input.createdBy,
    ],
  );

  await exec(
    conn,
    `UPDATE ${mainTable('companies')} SET credits = credits + ? WHERE uuid = ?`,
    [input.amountMicros / 1_000_000, input.companyUuid],
  );

  return { applied: true, idempotencyKey: input.idempotencyKey };
}

export interface WriteOffResult {
  write_off_uuid: string;
  invoice_uuid: string;
  amountMicros: number;
  journal_uuid: string;
  invoice_status: string;
}

/** Gives up on an unpaid invoice. The invoice stays; its status becomes uncollectible. */
export async function writeOffInvoice(
  conn: PoolConnection,
  invoiceUuid: string,
  input: { reason: string; approvalUuid: string | null; actorUuid: string | null; now?: Date },
): Promise<WriteOffResult> {
  const now = input.now ?? new Date();
  const invoice = await one<InvoiceRow>(conn, 'SELECT * FROM invoice WHERE uuid = ? FOR UPDATE', [
    invoiceUuid,
  ]);
  if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
  if (invoice.status === 'draft' || invoice.status === 'void') {
    throw ApiError.conflict(
      'INVOICE_NOT_WRITEABLE_OFF',
      `An invoice that is ${invoice.status} owes nothing to write off.`,
    );
  }

  const outstanding =
    toMicros(invoice.total_micros) -
    toMicros(invoice.paid_micros) -
    toMicros(invoice.credited_micros);
  if (outstanding <= 0) {
    throw ApiError.conflict('INVOICE_SETTLED', 'This invoice has nothing outstanding.');
  }

  const writeOffUuid = randomUUID();
  const journal = await postJournal(conn, {
    idempotencyKey: `write_off:${invoiceUuid}`,
    kind: 'write_off',
    postedAt: now,
    currency: invoice.currency,
    companyUuid: invoice.company_uuid,
    organisationUuid: invoice.organisation_uuid,
    refType: 'write_off',
    refUuid: writeOffUuid,
    createdBy: input.actorUuid,
    lines: [
      { account: ACCOUNTS.badDebt, side: 'debit', amountMicros: outstanding, memo: 'written off' },
      { account: ACCOUNTS.receivable, side: 'credit', amountMicros: outstanding, memo: 'written off' },
    ],
  });

  await exec(
    conn,
    `INSERT INTO invoice_write_off
       (uuid, invoice_uuid, company_uuid, amount_micros, currency, reason, approval_uuid, journal_uuid, created_by)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      writeOffUuid,
      invoiceUuid,
      invoice.company_uuid,
      outstanding,
      invoice.currency,
      input.reason.slice(0, 500),
      input.approvalUuid,
      journal.journalUuid,
      input.actorUuid,
    ],
  );

  await exec(conn, `UPDATE invoice SET status = 'uncollectible' WHERE uuid = ?`, [invoiceUuid]);

  return {
    write_off_uuid: writeOffUuid,
    invoice_uuid: invoiceUuid,
    amountMicros: outstanding,
    journal_uuid: journal.journalUuid,
    invoice_status: 'uncollectible',
  };
}
