import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { decide, getPermission, type TargetInput } from '../../packages/authz/src';
import { config } from '../config/env';
import { sendError } from '../core/responses';
import type { RouteDef } from '../core/registry';
import { ctxOf } from '../core/types';
import { findAdminByUuid } from '../services/admins';
import { raiseAlert } from '../services/alerts';
import {
  consumeApproval,
  createApproval,
  findUsableApproval,
  payloadHash,
} from '../services/approvals';
import { loadGrants } from '../services/grants';
import { findSession, sessionIsLive } from '../services/sessions';
import { TokenError, bearerFrom, verifyPlatformToken } from '../services/tokens';

function refuse(res: Response, req: Request, status: 401 | 403, code: string, message: string): void {
  const ctx = ctxOf(req);
  ctx.outcome = 'refused';
  ctx.reason = code;
  sendError(res, status, code, message);
}

/**
 * Resolves the caller. Signature first, so a customer token signed with
 * JWT_SECRET fails here and never reaches a table lookup (pack S4).
 */
export async function authenticate(req: Request, res: Response): Promise<boolean> {
  const ctx = ctxOf(req);
  const token = bearerFrom(req.headers.authorization);
  if (token === null) {
    refuse(res, req, 401, 'NO_TOKEN', 'This endpoint needs a platform token.');
    return false;
  }

  let claims;
  try {
    claims = verifyPlatformToken(token);
  } catch (err) {
    const reason = err instanceof TokenError ? err.reason : 'TOKEN_SIGNATURE_INVALID';
    refuse(res, req, 401, reason, 'This token is not a valid platform token.');
    return false;
  }

  const session = await findSession(claims.sid);
  if (session === null || !sessionIsLive(session)) {
    refuse(res, req, 401, 'SESSION_NOT_LIVE', 'This session has ended. Sign in again.');
    return false;
  }
  if (session.admin_user_uuid !== claims.sub) {
    refuse(res, req, 401, 'SESSION_MISMATCH', 'This session does not belong to this token.');
    return false;
  }

  const admin = await findAdminByUuid(claims.sub);
  if (admin === null) {
    refuse(res, req, 401, 'ADMIN_NOT_FOUND', 'This account no longer exists.');
    return false;
  }
  if (admin.status !== 'active') {
    refuse(res, req, 401, 'ADMIN_NOT_ACTIVE', 'This account is not active.');
    return false;
  }

  ctx.admin = {
    uuid: admin.uuid,
    email: admin.email,
    status: admin.status,
    sessionUuid: session.uuid,
    lastReauthAt: session.last_reauth_at,
  };
  return true;
}

/** Self-service routes need a finished sign-in but act only on the caller's own account. */
export function requireCompletedMfa(req: Request, res: Response): boolean {
  const token = bearerFrom(req.headers.authorization);
  if (token === null) return true;
  try {
    const claims = verifyPlatformToken(token);
    if (claims.mfa) return true;
  } catch {
    // authenticate() already reported the real reason
    return true;
  }
  refuse(res, req, 401, 'MFA_NOT_COMPLETED', 'Finish the one-time passcode step first.');
  return false;
}

function approvalReasonFrom(req: Request): string {
  const header = req.headers['x-approval-reason'];
  if (typeof header === 'string' && header.trim().length > 0) return header.trim().slice(0, 500);
  const body = req.body as Record<string, unknown> | undefined;
  const fromBody = body?.['approval_reason'];
  if (typeof fromBody === 'string' && fromBody.trim().length > 0) return fromBody.trim().slice(0, 500);
  return 'Not stated by the requester';
}

/** Builds the middleware chain the route registry puts in front of every handler. */
export function gateFor(route: RouteDef, label: string): RequestHandler[] {
  if (route.public === true) {
    return [
      (req: Request, _res: Response, next: NextFunction): void => {
        const ctx = ctxOf(req);
        ctx.routeLabel = label;
        if (route.skipAudit === true) ctx.auditRequired = false;
        next();
      },
    ];
  }

  if (route.selfService === true) {
    return [
      (req: Request, res: Response, next: NextFunction): void => {
        ctxOf(req).routeLabel = label;
        void authenticate(req, res)
          .then((ok) => {
            if (!ok) return;
            if (!requireCompletedMfa(req, res)) return;
            next();
          })
          .catch(next);
      },
    ];
  }

  const permission = route.permission as string;

  return [
    (req: Request, res: Response, next: NextFunction): void => {
      const ctx = ctxOf(req);
      ctx.routeLabel = label;
      ctx.permissionKey = permission;
      const def = getPermission(permission);
      ctx.isRead = def?.auditAsRead ?? false;

      void (async (): Promise<void> => {
        if (!(await authenticate(req, res))) return;
        if (!requireCompletedMfa(req, res)) return;

        const admin = ctx.admin;
        if (admin === null) return;

        let target: TargetInput | null = null;
        try {
          target = route.target ? await route.target(req) : null;
        } catch {
          target = null; // an unresolvable target fails closed in the scope test
        }
        ctx.target = target;

        const grants = await loadGrants(admin.uuid);
        const payload = route.approvalPayload ? route.approvalPayload(req) : (req.body ?? null);
        const hash = payloadHash(payload);
        const usable = await findUsableApproval({
          permissionKey: permission,
          requestedBy: admin.uuid,
          payloadHash: hash,
        });

        const decision = decide({
          admin: { uuid: admin.uuid, email: admin.email, status: admin.status },
          grants,
          permission,
          target,
          now: Date.now(),
          reauthAt: admin.lastReauthAt === null ? null : admin.lastReauthAt.getTime(),
          approval: usable === null
            ? null
            : {
                uuid: usable.uuid,
                permissionKey: usable.permission_key,
                requestedByUuid: usable.requested_by,
                approvedByUuid: usable.decided_by,
                status: usable.status,
                expiresAtMs: usable.expires_at.getTime(),
                consumedAtMs: usable.consumed_at === null ? null : usable.consumed_at.getTime(),
              },
        });

        ctx.grantUuid = decision.grantUuid;
        ctx.breakGlass = decision.breakGlass;
        ctx.reason = decision.reason;

        if (decision.breakGlass) {
          await raiseAlert({
            kind: 'break_glass_used',
            message: `break-glass grant used for ${permission} on ${label}`,
            actorUuid: admin.uuid,
            actorEmail: admin.email,
            details: { permission, route: label, grant: decision.grantUuid },
          });
        }

        if (decision.outcome === 'refuse') {
          ctx.outcome = 'refused';
          res.setHeader('X-Platform-Gate', 'refuse');
          sendError(
            res,
            decision.status === 401 ? 401 : 403,
            decision.reason,
            messageFor(decision.reason, permission),
          );
          return;
        }

        if (decision.outcome === 'pending') {
          ctx.outcome = 'pending';
          res.setHeader('X-Platform-Gate', 'pending');
          const created = await createApproval({
            permissionKey: permission,
            method: req.method,
            route: label,
            payload,
            targetType: target?.type ?? null,
            targetId: target?.id ?? null,
            companyUuid: target?.companyUuid ?? null,
            organisationUuid: target?.organisationUuid ?? null,
            reason: approvalReasonFrom(req),
            requestedBy: admin.uuid,
          });
          res.status(202).json({
            data: {
              approval_request_uuid: created.uuid,
              permission_key: permission,
              status: 'pending',
              expires_at: created.expires_at.toISOString(),
              reason: decision.reason,
              message: pendingMessageFor(permission),
            },
            data_as_of: new Date().toISOString(),
          });
          return;
        }

        // Allowed. A two-person approval is spent before the handler runs, so two
        // requests cannot ride the same approval.
        if (decision.requiresTwoPerson && usable !== null) {
          const spent = await consumeApproval(usable.uuid);
          if (!spent) {
            ctx.outcome = 'refused';
            ctx.reason = 'APPROVAL_ALREADY_USED';
            sendError(res, 409, 'APPROVAL_ALREADY_USED', 'That approval has already been used.');
            return;
          }
          ctx.approvalUuid = usable.uuid;
          ctx.approvalApprovedBy = usable.decided_by;
        }

        ctx.outcome = 'allowed';
        ctx.reason = 'ALLOWED';
        res.setHeader('X-Platform-Gate', 'allow');
        next();
      })().catch(next);
    },
  ];
}

/** Why a second administrator is being asked for, in words a console can print. */
function pendingMessageFor(permission: string): string {
  switch (permission) {
    case 'plan.migrate':
      return 'This migration raises the price for at least one customer, so a second administrator must agree. Nothing has moved.';
    case 'credit.issue':
      return 'This credit is above the bound one administrator may issue alone, so a second administrator must agree.';
    case 'admin.grant':
      return 'Granting the platform owner role needs a second administrator to agree.';
    default:
      return `${permission} needs a second administrator holding the same capability to agree. Nothing has changed.`;
  }
}

function messageFor(reason: string, permission: string): string {
  switch (reason) {
    case 'REAUTH_REQUIRED':
      return `Confirm your password again before using ${permission}. Your session stays open.`;
    case 'TARGET_OUT_OF_SCOPE':
      return 'That customer is outside what you have been given access to.';
    case 'SCOPED_GRANT_CANNOT_HOLD_KEY':
      return `${permission} is not available on a grant limited to named customers.`;
    case 'NO_GRANT_FOR_PERMISSION':
    case 'NO_LIVE_GRANT':
      return `You do not have access to ${permission}.`;
    default:
      return `Refused: ${reason}.`;
  }
}

export function reauthWindowMs(): number {
  return config().reauthWindowMinutes * 60 * 1000;
}
