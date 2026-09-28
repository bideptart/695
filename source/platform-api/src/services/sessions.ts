import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { config } from '../config/env';
import { control } from '../db/pool';
import { exec, one } from '../db/query';

export interface SessionRow extends RowDataPacket {
  uuid: string;
  admin_user_uuid: string;
  issued_at: Date;
  expires_at: Date;
  last_reauth_at: Date | null;
  mfa_passed: number;
  revoked_at: Date | null;
  revoked_reason: string | null;
}

export async function createSession(input: {
  adminUuid: string;
  ip: string;
  userAgent: string;
  mfaPassed: boolean;
  ttlHours?: number;
}, pool: Pool = control()): Promise<SessionRow> {
  const uuid = randomUUID();
  const now = new Date();
  const ttl = input.ttlHours ?? config().sessionTtlHours;
  const expiresAt = new Date(now.getTime() + ttl * 3600 * 1000);
  await exec(
    pool,
    `INSERT INTO admin_session
       (uuid, admin_user_uuid, issued_at, expires_at, last_reauth_at, mfa_passed, ip, user_agent)
     VALUES (?,?,?,?,?,?,?,?)`,
    [
      uuid,
      input.adminUuid,
      now,
      expiresAt,
      input.mfaPassed ? now : null,
      input.mfaPassed ? 1 : 0,
      input.ip,
      input.userAgent.slice(0, 255),
    ],
  );
  const created = await findSession(uuid, pool);
  if (created === null) throw new Error('admin_session row vanished immediately after insert');
  return created;
}

export async function findSession(uuid: string, pool: Pool = control()): Promise<SessionRow | null> {
  return one<SessionRow>(pool, 'SELECT * FROM admin_session WHERE uuid = ?', [uuid]);
}

export function sessionIsLive(session: SessionRow, now = new Date()): boolean {
  if (session.revoked_at !== null) return false;
  return session.expires_at.getTime() > now.getTime();
}

export async function markMfaPassed(uuid: string, pool: Pool = control()): Promise<void> {
  await exec(
    pool,
    'UPDATE admin_session SET mfa_passed = 1, last_reauth_at = NOW(3) WHERE uuid = ?',
    [uuid],
  );
}

export async function touchReauth(uuid: string, pool: Pool = control()): Promise<void> {
  await exec(pool, 'UPDATE admin_session SET last_reauth_at = NOW(3) WHERE uuid = ?', [uuid]);
}

export async function revokeSession(
  uuid: string,
  reason: string,
  pool: Pool = control(),
): Promise<boolean> {
  const result = await exec(
    pool,
    'UPDATE admin_session SET revoked_at = NOW(), revoked_reason = ? WHERE uuid = ? AND revoked_at IS NULL',
    [reason.slice(0, 64), uuid],
  );
  return result.affectedRows === 1;
}

export async function revokeAllSessionsFor(
  adminUuid: string,
  reason: string,
  pool: Pool = control(),
): Promise<number> {
  const result = await exec(
    pool,
    'UPDATE admin_session SET revoked_at = NOW(), revoked_reason = ? WHERE admin_user_uuid = ? AND revoked_at IS NULL',
    [reason.slice(0, 64), adminUuid],
  );
  return result.affectedRows;
}
