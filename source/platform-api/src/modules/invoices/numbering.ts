// Invoice numbering. Gapless, per organisation, allocated ONLY at issue.
//
// A draft has no number. That is the whole point: a run that builds a thousand
// drafts and is then thrown away must not burn a thousand numbers, because a
// gap in an invoice sequence is a question an auditor will ask about.
//
// The allocation takes a row lock on the sequence, so two issues at once queue
// instead of colliding. It must be called inside a transaction.

import type { PoolConnection } from 'mysql2/promise';
import { exec, one, type Row } from '../../db/query';

export const PLATFORM_SCOPE = 'PLATFORM';

interface SequenceRow extends Row {
  prefix: string;
  next_value: number | string;
}

export interface AllocatedNumber {
  number: string;
  sequenceValue: number;
  prefix: string;
}

/**
 * Formats as PREFIX-SCOPE-YYYY-000123, for example INV-A1B2C3D4-2026-000001.
 *
 * The scope segment is there because the sequence is gapless PER ORGANISATION
 * while the number has to be unique across the whole platform. Without it, two
 * organisations both reach 000001 and collide. The format is an owner decision
 * and is recorded in HANDOVER-PA7.md.
 *
 * The counter does not reset in January. A reset would be the one thing that
 * reliably puts a gap in the sequence when an invoice straddles the year end.
 */
export function formatNumber(prefix: string, scope: string, year: number, value: number): string {
  return `${prefix}-${scope}-${year}-${String(value).padStart(6, '0')}`;
}

/** A short, stable, readable tag for an organisation. */
export function scopeTag(organisationUuid: string): string {
  if (organisationUuid === PLATFORM_SCOPE) return PLATFORM_SCOPE;
  const hex = organisationUuid.replace(/-/g, '').toUpperCase();
  return hex.length >= 8 ? hex.slice(0, 8) : hex.padEnd(8, '0');
}

export async function allocateNumber(
  conn: PoolConnection,
  organisationUuid: string,
  issuedAt: Date,
  table: 'invoice' | 'credit_note' = 'invoice',
): Promise<AllocatedNumber> {
  const scope = table === 'invoice' ? organisationUuid : `CN:${organisationUuid}`;
  const defaultPrefix = table === 'invoice' ? 'INV' : 'CN';

  await exec(
    conn,
    `INSERT INTO invoice_number_sequence (organisation_uuid, prefix, next_value)
     VALUES (?,?,1)
     ON DUPLICATE KEY UPDATE organisation_uuid = organisation_uuid`,
    [scope, defaultPrefix],
  );

  const row = await one<SequenceRow>(
    conn,
    'SELECT prefix, next_value FROM invoice_number_sequence WHERE organisation_uuid = ? FOR UPDATE',
    [scope],
  );
  if (row === null) throw new Error(`No number sequence for ${scope} after creating one.`);

  const value = Number(row.next_value);
  await exec(
    conn,
    'UPDATE invoice_number_sequence SET next_value = ? WHERE organisation_uuid = ?',
    [value + 1, scope],
  );

  return {
    number: formatNumber(row.prefix, scopeTag(organisationUuid), issuedAt.getUTCFullYear(), value),
    sequenceValue: value,
    prefix: row.prefix,
  };
}

/** True when the numbers issued for an organisation run 1,2,3,... with nothing missing. */
export function isGapless(sequenceValues: readonly number[]): boolean {
  const sorted = [...sequenceValues].sort((a, b) => a - b);
  return sorted.every((v, i) => v === i + 1);
}
