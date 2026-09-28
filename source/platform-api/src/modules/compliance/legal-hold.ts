// Legal hold. One exported check, so anything that would destroy data can ask
// first without knowing how holds are stored.
//
// This is the function PA-1's company purge dry-run calls. It is the only
// change lane PA-8 makes outside its own directories.

import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../../db/pool';
import { rows } from '../../db/query';

export interface LegalHoldBlock {
  blocked: boolean;
  holds: {
    uuid: string;
    matter_ref: string;
    reason: string;
    subject_ref: string | null;
    placed_at: Date;
  }[];
  /** True when the question could not be answered, which also blocks. */
  unknown: boolean;
  note: string;
}

/**
 * Whether a legal hold stops data for this company being destroyed.
 *
 * Fails closed: if the hold table cannot be read, the answer is "blocked", not
 * "no hold found". A purge must never proceed because a query failed.
 */
export async function legalHoldBlocking(
  companyUuid: string,
  subjectRef: string | null = null,
): Promise<LegalHoldBlock> {
  try {
    const found = await rows<RowDataPacket>(
      control(),
      `SELECT uuid, matter_ref, reason, subject_ref, placed_at
         FROM legal_hold
        WHERE company_uuid = ? AND lifted_at IS NULL
          AND (subject_ref IS NULL OR ? IS NULL OR subject_ref = ?)
        ORDER BY placed_at ASC`,
      [companyUuid, subjectRef, subjectRef],
    );
    const holds = found.map((r) => ({
      uuid: String(r['uuid']),
      matter_ref: String(r['matter_ref']),
      reason: String(r['reason']),
      subject_ref: (r['subject_ref'] as string | null) ?? null,
      placed_at: new Date(r['placed_at'] as Date),
    }));
    return {
      blocked: holds.length > 0,
      holds,
      unknown: false,
      note:
        holds.length > 0
          ? `${holds.length} legal hold(s) are in force. Nothing may be deleted or aged out for this company.`
          : 'No legal hold is in force for this company.',
    };
  } catch (err) {
    return {
      blocked: true,
      holds: [],
      unknown: true,
      note:
        'The legal hold register could not be read, so this is treated as held. ' +
        `Reason: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Whether retention deletion may run for this company. Same answer, named for its caller. */
export async function retentionAllowed(companyUuid: string): Promise<{ allowed: boolean; reason: string }> {
  const hold = await legalHoldBlocking(companyUuid);
  return {
    allowed: !hold.blocked,
    reason: hold.note,
  };
}
