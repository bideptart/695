// The impersonation ticket. Format agreed with lane PA-2 (default-api); the
// normative description is docs/IMPERSONATION-TICKET.md. Both sides must agree
// exactly, so change this file and that document together.

import { createHash, randomUUID } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { config } from '../../config/env';

export const TICKET_AUDIENCE = 'mcm-impersonation';
export const TICKET_ISSUER = 'platform-api';
/** A ticket may never be minted further ahead than this. */
export const TICKET_MAX_LIFETIME_SECONDS = 60;

export interface TicketClaims extends JwtPayload {
  jti: string;
  /** impersonation_session.uuid */
  sid: string;
  admin_uuid: string;
  admin_session_uuid: string;
  company_uuid: string;
  user_uuid: string;
  iat: number;
  exp: number;
}

export interface MintTicketInput {
  sessionUuid: string;
  adminUuid: string;
  adminSessionUuid: string;
  companyUuid: string;
  targetUserUuid: string;
  lifetimeSeconds?: number;
}

/** Signed with ADMIN_JWT_SECRET; the audience is what keeps it apart from a session token. */
export function mintTicket(input: MintTicketInput): {
  ticket: string;
  hash: string;
  expiresAt: Date;
  lifetimeSeconds: number;
} {
  const lifetime = Math.min(
    input.lifetimeSeconds ?? config().impersonation.ticketTtlSeconds,
    TICKET_MAX_LIFETIME_SECONDS,
  );
  const ticket = jwt.sign(
    {
      jti: randomUUID(),
      sid: input.sessionUuid,
      admin_uuid: input.adminUuid,
      admin_session_uuid: input.adminSessionUuid,
      company_uuid: input.companyUuid,
      user_uuid: input.targetUserUuid,
    },
    config().adminJwtSecret,
    {
      algorithm: 'HS256',
      audience: TICKET_AUDIENCE,
      issuer: TICKET_ISSUER,
      expiresIn: lifetime,
    },
  );
  return {
    ticket,
    hash: hashTicket(ticket),
    expiresAt: new Date(Date.now() + lifetime * 1000),
    lifetimeSeconds: lifetime,
  };
}

export function hashTicket(ticket: string): string {
  return createHash('sha256').update(ticket).digest('hex');
}

export class TicketError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'TicketError';
    this.code = code;
  }
}

const REQUIRED: (keyof TicketClaims)[] = [
  'jti',
  'sid',
  'admin_uuid',
  'admin_session_uuid',
  'company_uuid',
  'user_uuid',
];

/** Signature, audience, shape and lifetime. Single use is enforced by the database. */
export function verifyTicket(ticket: string, nowMs: number = Date.now()): TicketClaims {
  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(ticket, config().adminJwtSecret, {
      algorithms: ['HS256'],
      audience: TICKET_AUDIENCE,
      issuer: TICKET_ISSUER,
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'unknown';
    throw new TicketError(
      name === 'TokenExpiredError' ? 'TICKET_EXPIRED' : 'TICKET_SIGNATURE_INVALID',
      'That ticket was not accepted.',
    );
  }
  if (typeof decoded === 'string') throw new TicketError('TICKET_MALFORMED', 'That ticket is not an object.');

  for (const field of REQUIRED) {
    const value = decoded[field as string];
    if (typeof value !== 'string' || value === '') {
      throw new TicketError(`TICKET_MISSING_${String(field).toUpperCase()}`, 'That ticket is incomplete.');
    }
  }

  const exp = Number(decoded.exp ?? 0);
  const iat = Number(decoded.iat ?? 0);
  if ((exp - iat) * 1000 > TICKET_MAX_LIFETIME_SECONDS * 1000 + 1000) {
    throw new TicketError('TICKET_LIFETIME_TOO_LONG', 'That ticket was minted for too long.');
  }
  if (exp * 1000 <= nowMs) throw new TicketError('TICKET_EXPIRED', 'That ticket has expired.');

  return decoded as TicketClaims;
}
