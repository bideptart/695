import type { Request } from 'express';
import type { TargetInput } from '../../packages/authz/src';
import type { AuditOutcome } from '../services/audit';

export interface AdminIdentity {
  uuid: string;
  email: string;
  status: 'active' | 'invited' | 'disabled';
  sessionUuid: string;
  lastReauthAt: Date | null;
}

export interface RequestContext {
  requestId: string;
  ip: string;
  userAgent: string;
  startedAt: number;
  admin: AdminIdentity | null;
  /** Set even when the caller is not authenticated, so a refusal names the key it wanted. */
  permissionKey: string | null;
  routeLabel: string;
  target: TargetInput | null;
  approvalUuid: string | null;
  /** Who the second person was, when a two-person approval was spent. */
  approvalApprovedBy: string | null;
  grantUuid: string | null;
  breakGlass: boolean;
  impersonationUuid: string | null;
  isRead: boolean;
  /** What a handler changed, named in the audit row. */
  changes: Record<string, unknown> | null;
  outcome: AuditOutcome | null;
  reason: string | null;
  /** False only for health: a liveness probe must not depend on the audit table. */
  auditRequired: boolean;
  /** Set once this request's audit decision (written, or refused) is final. */
  auditWritten: boolean;
}

export interface PlatformRequest extends Request {
  ctx: RequestContext;
}

export function ctxOf(req: Request): RequestContext {
  const ctx = (req as PlatformRequest).ctx;
  if (!ctx) throw new Error('request context missing: requestContext middleware did not run');
  return ctx;
}

export function adminOf(req: Request): AdminIdentity {
  const admin = ctxOf(req).admin;
  if (!admin) throw new Error('admin missing on an authenticated route');
  return admin;
}

/**
 * A handler refusing after the gate allowed. The status decides the audit
 * OUTCOME; this records WHY, replacing the gate's 'ALLOWED', which by then is
 * no longer true. Audit defect D-PA8-1.
 */
export function recordRefusal(req: Request, code: string): void {
  ctxOf(req).reason = code;
}

export function recordChanges(req: Request, changes: Record<string, unknown>): void {
  const ctx = ctxOf(req);
  ctx.changes = { ...(ctx.changes ?? {}), ...changes };
}
