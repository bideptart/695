// The double-entry ledger (pack W4.2). Every business event posts one journal
// whose debits equal its credits, keyed so a replay posts nothing twice.
//
// Credit notes DEBIT revenue directly rather than sitting in a contra account.
// That is deliberate: the pack's control is "issue a credit note, all three
// paths move together", and they only do if revenue is one number.

import { randomUUID } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control } from '../../db/pool';
import { exec, one, rows, type Executor, type Row } from '../../db/query';
import { sumMicros, toMicros } from './money';

export const ACCOUNTS = {
  cash: '1000',
  receivable: '1100',
  walletLiability: '2100',
  taxPayable: '2200',
  revenue: '4000',
  badDebt: '6000',
} as const;

export type LedgerSide = 'debit' | 'credit';

export interface PostingLine {
  account: string;
  side: LedgerSide;
  amountMicros: number;
  memo?: string;
}

export interface JournalInput {
  idempotencyKey: string;
  kind: string;
  postedAt: Date;
  currency: string;
  companyUuid: string | null;
  organisationUuid: string | null;
  refType: string;
  refUuid: string;
  createdBy: string | null;
  lines: readonly PostingLine[];
}

export interface JournalResult {
  journalUuid: string;
  posted: boolean;
  amountMicros: number;
}

interface JournalRow extends Row {
  uuid: string;
  amount_micros: number | string;
}

/**
 * Posts one balanced journal. Returns posted: false when the key was already
 * used, which is what makes issuing, paying and crediting safe to replay.
 */
export async function postJournal(
  conn: PoolConnection,
  input: JournalInput,
): Promise<JournalResult> {
  const lines = input.lines.filter((l) => Math.trunc(l.amountMicros) !== 0);
  if (lines.length === 0) {
    return { journalUuid: '', posted: false, amountMicros: 0 };
  }

  const debits = sumMicros(lines.filter((l) => l.side === 'debit').map((l) => l.amountMicros));
  const credits = sumMicros(lines.filter((l) => l.side === 'credit').map((l) => l.amountMicros));
  if (debits !== credits) {
    throw new Error(
      `Journal "${input.kind}" is not balanced: ${debits} debit against ${credits} credit micros.`,
    );
  }
  if (lines.some((l) => l.amountMicros < 0)) {
    throw new Error('A ledger amount is always positive. The side says which way it goes.');
  }

  const existing = await one<JournalRow>(
    conn,
    'SELECT uuid, amount_micros FROM ledger_journal WHERE idempotency_key = ?',
    [input.idempotencyKey],
  );
  if (existing !== null) {
    return {
      journalUuid: existing.uuid,
      posted: false,
      amountMicros: toMicros(existing.amount_micros),
    };
  }

  const journalUuid = randomUUID();
  await exec(
    conn,
    `INSERT INTO ledger_journal (uuid, idempotency_key, kind, amount_micros, currency, posted_at, created_by)
     VALUES (?,?,?,?,?,?,?)`,
    [journalUuid, input.idempotencyKey, input.kind, debits, input.currency, input.postedAt, input.createdBy],
  );

  for (const line of lines) {
    await exec(
      conn,
      `INSERT INTO ledger_entry
         (uuid, journal_uuid, account_code, side, amount_micros, currency, company_uuid,
          organisation_uuid, ref_type, ref_uuid, memo, posted_at, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        randomUUID(),
        journalUuid,
        line.account,
        line.side,
        Math.trunc(line.amountMicros),
        input.currency,
        input.companyUuid,
        input.organisationUuid,
        input.refType,
        input.refUuid,
        line.memo ?? null,
        input.postedAt,
        input.createdBy,
      ],
    );
  }

  return { journalUuid, posted: true, amountMicros: debits };
}

export interface AccountMovement {
  account_code: string;
  debit_micros: number;
  credit_micros: number;
  net_micros: number;
  entry_count: number;
}

interface MovementRow extends Row {
  account_code: string;
  debit_micros: number | string | null;
  credit_micros: number | string | null;
  entry_count: number;
}

/** Movement on every account between two dates, for the trial balance and the proof. */
export async function movements(
  from: string,
  to: string,
  ex: Executor = control(),
): Promise<AccountMovement[]> {
  const found = await rows<MovementRow>(
    ex,
    `SELECT account_code,
            SUM(CASE WHEN side = 'debit' THEN amount_micros ELSE 0 END) AS debit_micros,
            SUM(CASE WHEN side = 'credit' THEN amount_micros ELSE 0 END) AS credit_micros,
            COUNT(*) AS entry_count
       FROM ledger_entry
      WHERE posted_at >= ? AND posted_at < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY account_code
      ORDER BY account_code`,
    [from, to],
  );
  return found.map((r) => {
    const debit = toMicros(r.debit_micros);
    const credit = toMicros(r.credit_micros);
    return {
      account_code: r.account_code,
      debit_micros: debit,
      credit_micros: credit,
      net_micros: credit - debit,
      entry_count: Number(r.entry_count),
    };
  });
}

/** Revenue recognised in a period: credits to 4000 less debits to 4000. */
export async function netRevenueMicros(
  from: string,
  to: string,
  ex: Executor = control(),
): Promise<number> {
  const all = await movements(from, to, ex);
  const revenue = all.find((m) => m.account_code === ACCOUNTS.revenue);
  return revenue === undefined ? 0 : revenue.net_micros;
}

/** Every journal must balance. A non-zero answer here is a defect, not a rounding. */
export async function unbalancedJournals(ex: Executor = control()): Promise<string[]> {
  const found = await rows<Row & { journal_uuid: string }>(
    ex,
    `SELECT journal_uuid
       FROM ledger_entry
      GROUP BY journal_uuid
     HAVING SUM(CASE WHEN side = 'debit' THEN amount_micros ELSE -amount_micros END) <> 0`,
  );
  return found.map((r) => r.journal_uuid);
}

export function assertKnownAccount(code: string): void {
  const known = Object.values(ACCOUNTS) as readonly string[];
  if (!known.includes(code)) {
    throw ApiError.badRequest('UNKNOWN_LEDGER_ACCOUNT', `${code} is not in the chart of accounts.`);
  }
}
