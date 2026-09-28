/* A COPY of lane PA-2's verifier, from
   /home/ucaas/wt-default-api-admin-gate/src/platformGate/impersonation.ts
   (read 21 September 2026). It is here so this repo can prove that a ticket it
   issues is accepted by the other half, without importing from that tree.

   If PA-2 changes their verifier, this copy and docs/IMPERSONATION-TICKET.md
   change with it, and the test below turns red until they agree again. */

import jwt from 'jsonwebtoken';

export const IMPERSONATION_AUDIENCE = 'mcm-impersonation';
export const PLATFORM_ISSUER = 'platform-api';
export const TICKET_MAX_LIFETIME_MS = 60_000;

export interface Pa2TicketClaims {
  sid: string;
  jti: string;
  adminUuid: string;
  adminSessionUuid: string;
  companyUuid: string;
  targetUserUuid: string;
  exp: number;
  iat: number;
}

export type Pa2TicketResult =
  | { ok: true; claims: Pa2TicketClaims }
  | { ok: false; reason: string };

export function pa2VerifyTicket(
  ticket: string,
  secret: string,
  now: number = Date.now(),
): Pa2TicketResult {
  let decoded: Record<string, unknown>;
  try {
    decoded = jwt.verify(ticket, secret, {
      algorithms: ['HS256'],
      audience: IMPERSONATION_AUDIENCE,
      issuer: PLATFORM_ISSUER,
    }) as Record<string, unknown>;
  } catch (err) {
    return { ok: false, reason: `TICKET_REJECTED:${(err as Error)?.name ?? 'unknown'}` };
  }

  if (!decoded || typeof decoded !== 'object') return { ok: false, reason: 'TICKET_NOT_AN_OBJECT' };
  for (const field of ['jti', 'sid', 'admin_uuid', 'admin_session_uuid', 'company_uuid', 'user_uuid']) {
    if (typeof decoded[field] !== 'string' || decoded[field] === '') {
      return { ok: false, reason: `TICKET_MISSING_${field.toUpperCase()}` };
    }
  }

  const exp = Number(decoded['exp'] ?? 0) * 1000;
  const iat = Number(decoded['iat'] ?? 0) * 1000;
  if (exp - iat > TICKET_MAX_LIFETIME_MS + 1000) return { ok: false, reason: 'TICKET_LIFETIME_TOO_LONG' };
  if (exp <= now) return { ok: false, reason: 'TICKET_EXPIRED' };

  return {
    ok: true,
    claims: {
      sid: decoded['sid'] as string,
      jti: decoded['jti'] as string,
      adminUuid: decoded['admin_uuid'] as string,
      adminSessionUuid: decoded['admin_session_uuid'] as string,
      companyUuid: decoded['company_uuid'] as string,
      targetUserUuid: decoded['user_uuid'] as string,
      exp,
      iat,
    },
  };
}
