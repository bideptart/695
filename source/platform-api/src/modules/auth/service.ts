import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control } from '../../db/pool';
import { exec, one } from '../../db/query';
import { adminIsLocked, findAdminByEmail, lockAdminUntil, recordLoginFailure, recordLoginSuccess, verifyPassword, type AdminRow } from '../../services/admins';
import { captchaVerifier } from '../../services/captcha';
import { openSecret, sealSecret } from '../../services/secret-box';
import { createSession, markMfaPassed } from '../../services/sessions';
import { mintPlatformToken } from '../../services/tokens';
import { verifyTotp } from '../../services/totp';

export interface LoginOutcome {
  ok: boolean;
  reason: string;
  status: number;
  token?: string;
  expiresAt?: Date;
  mfaRequired?: boolean;
  admin?: AdminRow;
}

async function recordAttempt(
  email: string,
  ip: string,
  succeeded: boolean,
  failureReason: string | null,
): Promise<void> {
  await exec(
    control(),
    'INSERT INTO admin_login_attempt (email, ip, succeeded, failure_reason, attempted_at) VALUES (?,?,?,?,?)',
    [email.toLowerCase().slice(0, 190), ip.slice(0, 45), succeeded ? 1 : 0, failureReason, new Date()],
  );
}

/** Failure velocity: recent failures for this email, and separately for this address. */
export async function recentFailures(email: string, ip: string): Promise<{ byEmail: number; byIp: number }> {
  const since = new Date(Date.now() - config().login.windowMinutes * 60 * 1000);
  const row = await one<RowDataPacket & { by_email: number; by_ip: number }>(
    control(),
    `SELECT
       SUM(CASE WHEN email = ? THEN 1 ELSE 0 END) AS by_email,
       SUM(CASE WHEN ip = ? THEN 1 ELSE 0 END) AS by_ip
     FROM admin_login_attempt
     WHERE succeeded = 0 AND attempted_at >= ?`,
    [email.toLowerCase(), ip, since],
  );
  return { byEmail: Number(row?.by_email ?? 0), byIp: Number(row?.by_ip ?? 0) };
}

export async function login(input: {
  email: string;
  password: string;
  captchaToken: string | null;
  ip: string;
  userAgent: string;
}): Promise<LoginOutcome> {
  const c = config();
  const captcha = await captchaVerifier().verify(input.captchaToken, input.ip);
  if (!captcha.ok) {
    await recordAttempt(input.email, input.ip, false, captcha.reason);
    return { ok: false, reason: captcha.reason, status: 400 };
  }

  const velocity = await recentFailures(input.email, input.ip);
  if (velocity.byEmail >= c.login.maxFailures || velocity.byIp >= c.login.maxFailures * 3) {
    await recordAttempt(input.email, input.ip, false, 'LOCKED_OUT');
    const admin = await findAdminByEmail(input.email);
    if (admin !== null) {
      await lockAdminUntil(admin.uuid, new Date(Date.now() + c.login.lockoutMinutes * 60 * 1000));
    }
    return { ok: false, reason: 'TOO_MANY_ATTEMPTS', status: 429 };
  }

  const admin = await findAdminByEmail(input.email);
  if (admin === null || admin.password_hash === null || admin.status !== 'active') {
    await recordAttempt(input.email, input.ip, false, 'BAD_CREDENTIALS');
    await recordLoginFailure(admin?.uuid ?? null);
    return { ok: false, reason: 'BAD_CREDENTIALS', status: 401 };
  }
  if (adminIsLocked(admin)) {
    await recordAttempt(input.email, input.ip, false, 'LOCKED_OUT');
    return { ok: false, reason: 'TOO_MANY_ATTEMPTS', status: 429 };
  }
  if (!(await verifyPassword(admin.password_hash, input.password))) {
    await recordAttempt(input.email, input.ip, false, 'BAD_CREDENTIALS');
    await recordLoginFailure(admin.uuid);
    return { ok: false, reason: 'BAD_CREDENTIALS', status: 401 };
  }

  const mfaRequired = admin.mfa_enrolled_at !== null;
  const session = await createSession({
    adminUuid: admin.uuid,
    ip: input.ip,
    userAgent: input.userAgent,
    mfaPassed: !mfaRequired,
  });
  const minted = mintPlatformToken({
    adminUuid: admin.uuid,
    sessionUuid: session.uuid,
    email: admin.email,
    mfaPassed: !mfaRequired,
  });

  await recordAttempt(input.email, input.ip, true, null);
  await recordLoginSuccess(admin.uuid);

  return {
    ok: true,
    reason: mfaRequired ? 'MFA_REQUIRED' : 'SIGNED_IN',
    status: 200,
    token: minted.token,
    expiresAt: minted.expiresAt,
    mfaRequired,
    admin,
  };
}

export async function completeMfa(input: {
  admin: AdminRow;
  sessionUuid: string;
  code: string;
}): Promise<{ ok: boolean; reason: string; token?: string; expiresAt?: Date }> {
  if (input.admin.mfa_secret_encrypted === null || input.admin.mfa_enrolled_at === null) {
    return { ok: false, reason: 'MFA_NOT_ENROLLED' };
  }
  const secret = openSecret(input.admin.mfa_secret_encrypted);
  if (!verifyTotp(secret, input.code)) return { ok: false, reason: 'MFA_CODE_REJECTED' };

  await markMfaPassed(input.sessionUuid);
  const minted = mintPlatformToken({
    adminUuid: input.admin.uuid,
    sessionUuid: input.sessionUuid,
    email: input.admin.email,
    mfaPassed: true,
  });
  return { ok: true, reason: 'SIGNED_IN', token: minted.token, expiresAt: minted.expiresAt };
}

/** Stores a not-yet-activated secret. mfa_enrolled_at stays NULL until confirmed. */
export async function beginMfaEnrolment(adminUuid: string, secret: string): Promise<void> {
  await exec(
    control(),
    'UPDATE admin_user SET mfa_secret_encrypted = ?, mfa_enrolled_at = NULL WHERE uuid = ?',
    [sealSecret(secret), adminUuid],
  );
}

export async function activateMfa(admin: AdminRow, code: string): Promise<boolean> {
  if (admin.mfa_secret_encrypted === null) return false;
  const secret = openSecret(admin.mfa_secret_encrypted);
  if (!verifyTotp(secret, code)) return false;
  await exec(control(), 'UPDATE admin_user SET mfa_enrolled_at = NOW() WHERE uuid = ?', [admin.uuid]);
  return true;
}

export function readEnrolledSecret(admin: AdminRow): string | null {
  return admin.mfa_secret_encrypted === null ? null : openSecret(admin.mfa_secret_encrypted);
}
