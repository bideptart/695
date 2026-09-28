import type { NextFunction, Request, Response } from 'express';
import { ctxOf } from '../core/types';
import { writeAudit, type AuditEntry, type AuditOutcome } from '../services/audit';

/**
 * Audit defect D-PA8-1. The outcome follows the FINAL RESPONSE STATUS, not the
 * gate's decision.
 *
 * It used to take whatever the gate had declared, so a request the gate allowed
 * and the HANDLER then refused — a cross-tenant recording access, reproduced by
 * the auditor over HTTP — was recorded `outcome='allowed'`, `reason='ALLOWED'`,
 * `status_code=403`. An investigator asking
 * `WHERE outcome='refused' AND permission_key='recording.play'` got nothing,
 * and the allowed and refused rows were indistinguishable on `outcome`.
 *
 * `allowed` now means, and only means, that the request did what it asked.
 *
 *   2xx (not 202) -> allowed        202 -> pending
 *   4xx           -> refused        5xx -> error
 *
 * Nothing is lost. WHY it was refused is in `reason`, and WHERE it was refused
 * is still answerable: `grant_uuid` is set only when the gate allowed, so
 * `outcome='refused' AND grant_uuid IS NOT NULL` is exactly "the gate let them
 * through and the handler said no".
 */
export function outcomeFor(status: number, _declared: AuditOutcome | null): AuditOutcome {
  if (status >= 500) return 'error';
  if (status === 202) return 'pending';
  if (status >= 400) return 'refused';
  if (status >= 200 && status < 300) return 'allowed';
  // 1xx and 3xx: this service returns neither, and guessing is worse than
  // saying so. Fail closed.
  return 'error';
}

function reasonFor(status: number, declared: string | null): string {
  // The gate writes 'ALLOWED' before the handler runs. If the handler then
  // refused, that word is wrong and the status is the only thing that knows.
  if (declared !== null && !(declared === 'ALLOWED' && status >= 400)) return declared;
  if (status === 404) return 'ROUTE_NOT_FOUND';
  if (status >= 500) return 'HANDLER_ERROR';
  // A handler that refuses without naming a code. The status is all there is.
  if (status >= 400) return `REFUSED_BY_HANDLER_${status}`;
  return `HTTP_${status}`;
}

/** The one audit entry this request will ever write, built from its final status. */
function entryFor(req: Request, status: number): AuditEntry {
  const ctx = ctxOf(req);
  return {
    occurredAt: new Date(),
    actorUuid: ctx.admin?.uuid ?? null,
    actorEmail: ctx.admin?.email ?? null,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    permissionKey: ctx.permissionKey,
    method: req.method,
    route: (req.originalUrl.split('?')[0] ?? req.originalUrl).slice(0, 255),
    targetType: ctx.target?.type ?? null,
    targetId: ctx.target?.id ?? null,
    companyUuid: ctx.target?.companyUuid ?? null,
    organisationUuid: ctx.target?.organisationUuid ?? null,
    changes: ctx.changes,
    outcome: outcomeFor(status, ctx.outcome),
    reason: reasonFor(status, ctx.reason).slice(0, 190),
    statusCode: status,
    requestId: ctx.requestId,
    impersonationUuid: ctx.impersonationUuid,
    isRead: ctx.isRead,
  };
}

/** Sent in place of the real response when the row that would have recorded it cannot be written. */
export function auditUnavailableBody(): { error: { code: 'AUDIT_UNAVAILABLE'; message: string } } {
  return {
    error: {
      code: 'AUDIT_UNAVAILABLE',
      message: 'This request could not be recorded, so it was refused. Try again shortly.',
    },
  };
}

/**
 * Writes this request's one audit row before anything is sent, or refuses the
 * response itself and returns false. THE FIX for the rehearsal's biggest
 * finding: the pack requires a row for every gate decision, refusals and
 * reads included, and a write that fails silently is not a fail-closed
 * system. Public routes still call this (and still fail closed) except
 * health, which never touches the audit table at all — `ctx.auditRequired`.
 *
 * Safe to call at most meaningfully once per request: a second call is a
 * no-op that returns the first call's result, via `ctx.auditWritten`. A
 * handler that streams its body directly (report CSV export) must call this
 * itself before writing anything; every other route is covered by the
 * `res.json` patch in `auditWriter` below.
 */
export async function auditGate(req: Request, res: Response): Promise<boolean> {
  const ctx = ctxOf(req);
  if (ctx.auditWritten) return true;
  if (!ctx.auditRequired) {
    ctx.auditWritten = true;
    return true;
  }
  try {
    await writeAudit(entryFor(req, res.statusCode));
    ctx.auditWritten = true;
    return true;
  } catch (err) {
    ctx.auditWritten = true;
    process.stderr.write(
      `AUDIT WRITE FAILED for ${ctx.requestId}: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    try {
      res.status(500).json(auditUnavailableBody());
    } catch {
      // The socket is already gone; there is nothing left to answer.
    }
    return false;
  }
}

/**
 * Gates every ordinary JSON response on the audit row landing first, by
 * patching `res.json` rather than listening for `finish` — by `finish` the
 * bytes are already on the wire and a failed write can no longer change the
 * answer. Mounted above the router so an unmatched route is audited too
 * (pack W2.1 control), and so ipAllowlist's own refusals are covered.
 */
export function auditWriter(req: Request, res: Response, next: NextFunction): void {
  const originalJson = res.json.bind(res);

  res.json = ((body: unknown): Response => {
    const ctx = ctxOf(req);
    // Already decided — either by this same patch a moment ago (the
    // AUDIT_UNAVAILABLE reply below re-entering res.json), or by a handler
    // that called auditGate itself before streaming a body. Send as asked.
    if (ctx.auditWritten) return originalJson(body);
    if (!ctx.auditRequired) {
      ctx.auditWritten = true;
      return originalJson(body);
    }
    void auditGate(req, res)
      .then((ok) => {
        if (!ok) return; // auditGate already sent AUDIT_UNAVAILABLE itself
        try {
          originalJson(body);
        } catch {
          // The socket is already gone; the audit row is still written, which is what matters.
        }
      })
      .catch((err: unknown) => {
        // auditGate itself has its own try/catch around the write; this only
        // fires if something unrelated broke (e.g. ctx missing). Fail closed.
        process.stderr.write(`AUDIT GATE CRASHED for ${ctx.requestId}: ${String(err)}\n`);
      });
    return res;
  }) as typeof res.json;

  next();
}
