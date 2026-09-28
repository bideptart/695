import type { NextFunction, Request, Response } from 'express';
import { ctxOf } from '../core/types';
import { sendError } from '../core/responses';
import { decideAllowlist, loadAllowlist } from '../services/ip-allowlist';

/**
 * Staff IP allow list. Applies to every route including login. An empty or
 * all-inactive list means allow, so an operator cannot lock the platform out by
 * creating the table.
 */
export function ipAllowlist(req: Request, res: Response, next: NextFunction): void {
  const ctx = ctxOf(req);
  void loadAllowlist()
    .then((entries) => {
      const decision = decideAllowlist(ctx.ip, entries);
      if (decision.allowed) {
        next();
        return;
      }
      ctx.outcome = 'refused';
      ctx.reason = decision.reason;
      sendError(res, 403, 'IP_NOT_ALLOWED', 'This address is not on the staff allow list.');
    })
    .catch((err: unknown) => next(err));
}
