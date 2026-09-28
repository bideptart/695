// The recording access decision and its append-only log (pack I4, S7).
//
// platform-api decides and records. It does not serve audio: media-api does
// that, and calls this first. A refusal is logged exactly as carefully as an
// allow, because "who listened to that call" is the question asked after an
// incident, and so is "who tried".

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { main } from '../../db/pool';
import { control } from '../../db/pool';
import { exec, one } from '../../db/query';
import { collate } from '../rollups/pa8-common';
import { legalHoldBlocking } from './legal-hold';

export type AccessReason =
  | 'ALLOWED_OWN_TENANT'
  | 'CROSS_TENANT'
  | 'COMPANY_NOT_FOUND'
  | 'RECORDING_COMPANY_UNKNOWN'
  | 'COMPANY_DELETED';

export interface AccessCheckInput {
  adminUuid: string | null;
  adminEmail: string | null;
  /** The company the caller says the recording belongs to. */
  requestedCompanyUuid: string;
  /** The company the recording actually belongs to, as media-api resolved it. */
  owningCompanyUuid: string;
  recordingRef: string;
  purpose: string | null;
  ip: string | null;
  requestId: string | null;
}

export interface AccessDecision {
  decision: 'allow' | 'deny';
  reason: AccessReason;
  message: string;
  log_uuid: string;
  company_uuid: string | null;
  tenant_db: string | null;
  legal_hold: { in_force: boolean; note: string };
  audited_as: 'read';
}

/** Decides, writes the log row, and returns both. The log row is never optional. */
export async function checkRecordingAccess(input: AccessCheckInput): Promise<AccessDecision> {
  const owning = await one<RowDataPacket>(
    main(),
    `SELECT uuid, db_name, deleted_at FROM companies WHERE ${collate('uuid')} = ${collate('?')}`,
    [input.owningCompanyUuid],
  );

  let decision: 'allow' | 'deny' = 'deny';
  let reason: AccessReason = 'CROSS_TENANT';
  let message = 'That recording belongs to a different customer.';

  if (owning === null) {
    reason = 'RECORDING_COMPANY_UNKNOWN';
    message = 'No customer owns that recording, so it cannot be played.';
  } else if (input.requestedCompanyUuid !== input.owningCompanyUuid) {
    reason = 'CROSS_TENANT';
    message = 'That recording belongs to a different customer.';
  } else if (owning['deleted_at'] !== null) {
    reason = 'COMPANY_DELETED';
    message = 'That customer has been deleted. Its recordings are not served.';
  } else {
    decision = 'allow';
    reason = 'ALLOWED_OWN_TENANT';
    message = 'Allowed. This read is on the record.';
  }

  const hold = await legalHoldBlocking(input.owningCompanyUuid);
  const logUuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO recording_access_log (uuid, admin_uuid, admin_email, company_uuid,
       requested_company_uuid, tenant_db, recording_ref, purpose, decision, reason, ip, request_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      logUuid,
      input.adminUuid,
      input.adminEmail,
      owning === null ? null : String(owning['uuid']),
      input.requestedCompanyUuid,
      owning === null ? null : ((owning['db_name'] as string | null) ?? null),
      input.recordingRef,
      input.purpose,
      decision,
      reason,
      input.ip,
      input.requestId,
    ],
  );

  return {
    decision,
    reason,
    message,
    log_uuid: logUuid,
    company_uuid: owning === null ? null : String(owning['uuid']),
    tenant_db: owning === null ? null : ((owning['db_name'] as string | null) ?? null),
    legal_hold: {
      in_force: hold.blocked,
      note: hold.note,
    },
    audited_as: 'read',
  };
}
