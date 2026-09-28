import jwt, { type JwtPayload } from 'jsonwebtoken';
import { config } from '../config/env';

export const PLATFORM_AUDIENCE = 'mcm-platform';
export const PLATFORM_ISSUER = 'platform-api';

export interface PlatformTokenClaims extends JwtPayload {
  sub: string;
  sid: string;
  email: string;
  /** Present and false between login and MFA verification. */
  mfa: boolean;
}

export interface MintedToken {
  token: string;
  expiresAt: Date;
}

/** Contract 3.1: HS256, ADMIN_JWT_SECRET, aud mcm-platform, iss platform-api, 8 h, no remember-me. */
export function mintPlatformToken(input: {
  adminUuid: string;
  sessionUuid: string;
  email: string;
  mfaPassed: boolean;
  ttlHours?: number;
}): MintedToken {
  const c = config();
  const ttlHours = input.ttlHours ?? c.sessionTtlHours;
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
  const token = jwt.sign(
    { sid: input.sessionUuid, email: input.email, mfa: input.mfaPassed },
    c.adminJwtSecret,
    {
      algorithm: 'HS256',
      subject: input.adminUuid,
      audience: PLATFORM_AUDIENCE,
      issuer: PLATFORM_ISSUER,
      expiresIn: `${ttlHours}h`,
    },
  );
  return { token, expiresAt };
}

export class TokenError extends Error {
  readonly reason: string;
  constructor(reason: string, message: string) {
    super(message);
    this.name = 'TokenError';
    this.reason = reason;
  }
}

/**
 * Verifies signature first. A customer token signed with JWT_SECRET fails here,
 * on the signature, before any table is consulted (pack S4).
 */
export function verifyPlatformToken(token: string): PlatformTokenClaims {
  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(token, config().adminJwtSecret, {
      algorithms: ['HS256'],
      audience: PLATFORM_AUDIENCE,
      issuer: PLATFORM_ISSUER,
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'JsonWebTokenError';
    if (name === 'TokenExpiredError') throw new TokenError('TOKEN_EXPIRED', 'token has expired');
    throw new TokenError('TOKEN_SIGNATURE_INVALID', 'token signature or claims are not valid');
  }
  if (typeof decoded === 'string') throw new TokenError('TOKEN_MALFORMED', 'token payload is not an object');
  const sub = decoded.sub;
  const sid = decoded['sid'];
  if (typeof sub !== 'string' || typeof sid !== 'string') {
    throw new TokenError('TOKEN_MALFORMED', 'token is missing sub or sid');
  }
  return {
    ...decoded,
    sub,
    sid,
    email: typeof decoded['email'] === 'string' ? decoded['email'] : '',
    mfa: decoded['mfa'] === true,
  };
}

export function bearerFrom(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? (match[1] as string) : null;
}
