import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { accounts } from '../db/schema.js';
import { introspectToken } from '../services/introspection.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      accountId?: string;
    }
  }
}

async function resolveAccountId(externalOrgId: string, orgName: string | null): Promise<string> {
  const existing = await db.query.accounts.findFirst({ where: eq(accounts.externalOrgId, externalOrgId) });
  if (existing) return existing.id;

  const [created] = await db
    .insert(accounts)
    .values({ externalOrgId, name: orgName })
    .onConflictDoUpdate({ target: accounts.externalOrgId, set: { name: orgName } })
    .returning({ id: accounts.id });
  return created.id;
}

/**
 * Requires a valid bearer token, introspected against unified3's own main
 * backend (see services/introspection.ts). Fails closed on any doubt —
 * missing header, invalid token, or an unreachable introspection endpoint
 * all result in 401, never a pass-through.
 *
 * NOTE (flagged in the plan as a Phase 1 limitation): a successful
 * introspection is treated as sufficient authorization for every route,
 * including admin-mutating ones — there's no verified "admin role" check
 * yet, since the introspection response's exact shape (and whether it
 * carries a role field at all) hasn't been confirmed against a real
 * request. Tighten once that's known.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;

  if (!token) {
    res.status(401).json({ success: false, error: { code: 'UNAUTHENTICATED', message: 'Missing bearer token' } });
    return;
  }

  const identity = await introspectToken(token);
  if (!identity) {
    res.status(401).json({ success: false, error: { code: 'UNAUTHENTICATED', message: 'Invalid or expired session' } });
    return;
  }

  try {
    req.accountId = await resolveAccountId(identity.externalOrgId, identity.orgName);
    next();
  } catch (err) {
    next(err);
  }
}

/** Same validation, for use in the Socket.IO handshake middleware. */
export async function authenticateSocketToken(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const identity = await introspectToken(token);
  if (!identity) return null;
  return resolveAccountId(identity.externalOrgId, identity.orgName);
}
