import { createHash, randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { ApprovalInput } from '../../packages/authz/src';
import { config } from '../config/env';
import { control } from '../db/pool';
import { exec, one } from '../db/query';
import { redact } from './audit';

export interface ApprovalRow extends RowDataPacket {
  id: number;
  uuid: string;
  permission_key: string;
  method: string;
  route: string;
  payload_hash: string;
  payload: unknown;
  target_type: string | null;
  target_id: string | null;
  company_uuid: string | null;
  organisation_uuid: string | null;
  reason: string;
  requested_by: string;
  requested_at: Date;
  status: 'pending' | 'approved' | 'rejected' | 'consumed' | 'expired';
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  consumed_at: Date | null;
  expires_at: Date;
}

export function payloadHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload ?? null)).digest('hex');
}

export function toDecisionInput(row: ApprovalRow): ApprovalInput {
  return {
    uuid: row.uuid,
    permissionKey: row.permission_key,
    requestedByUuid: row.requested_by,
    approvedByUuid: row.decided_by,
    status: row.status,
    expiresAtMs: row.expires_at.getTime(),
    consumedAtMs: row.consumed_at === null ? null : row.consumed_at.getTime(),
  };
}

export async function findApproval(uuid: string, pool: Pool = control()): Promise<ApprovalRow | null> {
  return one<ApprovalRow>(pool, 'SELECT * FROM approval_request WHERE uuid = ?', [uuid]);
}

/**
 * Finds a usable approval for this exact request: same key, same payload, raised
 * by this admin, approved by somebody else, not consumed, not expired.
 */
export async function findUsableApproval(input: {
  permissionKey: string;
  requestedBy: string;
  payloadHash: string;
  now?: Date;
}, pool: Pool = control()): Promise<ApprovalRow | null> {
  const now = input.now ?? new Date();
  return one<ApprovalRow>(
    pool,
    `SELECT * FROM approval_request
      WHERE permission_key = ? AND requested_by = ? AND payload_hash = ?
        AND status = 'approved' AND consumed_at IS NULL AND expires_at > ?
      ORDER BY id DESC LIMIT 1`,
    [input.permissionKey, input.requestedBy, input.payloadHash, now],
  );
}

export interface CreateApprovalInput {
  permissionKey: string;
  method: string;
  route: string;
  payload: unknown;
  targetType: string | null;
  targetId: string | null;
  companyUuid: string | null;
  organisationUuid: string | null;
  reason: string;
  requestedBy: string;
}

export async function createApproval(
  input: CreateApprovalInput,
  pool: Pool = control(),
): Promise<ApprovalRow> {
  const uuid = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config().approvalTtlMinutes * 60 * 1000);
  await exec(
    pool,
    `INSERT INTO approval_request
       (uuid, permission_key, method, route, payload_hash, payload, target_type, target_id,
        company_uuid, organisation_uuid, reason, requested_by, requested_at, status, expires_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'pending', ?)`,
    [
      uuid,
      input.permissionKey,
      input.method,
      input.route,
      payloadHash(input.payload),
      // The hash above covers the real payload, so an approval still binds to the
      // exact request; the stored copy a human reads is redacted.
      JSON.stringify(redact(input.payload ?? null)),
      input.targetType,
      input.targetId,
      input.companyUuid,
      input.organisationUuid,
      input.reason,
      input.requestedBy,
      now,
      expiresAt,
    ],
  );
  const created = await findApproval(uuid, pool);
  if (created === null) throw new Error('approval_request row vanished immediately after insert');
  return created;
}

/** Marks an approval used. Returns false if somebody else got there first. */
export async function consumeApproval(uuid: string, pool: Pool = control()): Promise<boolean> {
  const result = await exec(
    pool,
    `UPDATE approval_request
        SET status = 'consumed', consumed_at = NOW()
      WHERE uuid = ? AND status = 'approved' AND consumed_at IS NULL`,
    [uuid],
  );
  return result.affectedRows === 1;
}

export async function expireStaleApprovals(pool: Pool = control()): Promise<number> {
  const result = await exec(
    pool,
    `UPDATE approval_request SET status = 'expired'
      WHERE status IN ('pending','approved') AND expires_at <= NOW()`,
  );
  return result.affectedRows;
}
