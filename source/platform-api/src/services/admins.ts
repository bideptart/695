import type { Pool, RowDataPacket } from 'mysql2/promise';
import argon2 from 'argon2';
import { control } from '../db/pool';
import { exec, one } from '../db/query';

export interface AdminRow extends RowDataPacket {
  id: number;
  uuid: string;
  email: string;
  full_name: string | null;
  password_hash: string | null;
  status: 'invited' | 'active' | 'disabled';
  mfa_secret_encrypted: Buffer | null;
  mfa_enrolled_at: Date | null;
  legacy_admin_uuid: string | null;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
}

const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plaintext: string): Promise<string> {
  return argon2.hash(plaintext, ARGON2ID_OPTIONS);
}

export async function verifyPassword(hash: string, plaintext: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plaintext);
  } catch {
    return false;
  }
}

export async function findAdminByEmail(email: string, pool: Pool = control()): Promise<AdminRow | null> {
  return one<AdminRow>(pool, 'SELECT * FROM admin_user WHERE email = ?', [email.toLowerCase()]);
}

export async function findAdminByUuid(uuid: string, pool: Pool = control()): Promise<AdminRow | null> {
  return one<AdminRow>(pool, 'SELECT * FROM admin_user WHERE uuid = ?', [uuid]);
}

export async function recordLoginFailure(
  adminUuid: string | null,
  pool: Pool = control(),
): Promise<void> {
  if (adminUuid === null) return;
  await exec(
    pool,
    'UPDATE admin_user SET failed_login_count = failed_login_count + 1 WHERE uuid = ?',
    [adminUuid],
  );
}

export async function recordLoginSuccess(adminUuid: string, pool: Pool = control()): Promise<void> {
  await exec(
    pool,
    'UPDATE admin_user SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW() WHERE uuid = ?',
    [adminUuid],
  );
}

export async function lockAdminUntil(
  adminUuid: string,
  until: Date,
  pool: Pool = control(),
): Promise<void> {
  await exec(pool, 'UPDATE admin_user SET locked_until = ? WHERE uuid = ?', [until, adminUuid]);
}

export function adminIsLocked(admin: AdminRow, now = new Date()): boolean {
  return admin.locked_until !== null && admin.locked_until.getTime() > now.getTime();
}
