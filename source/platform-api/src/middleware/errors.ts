import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../core/errors';
import { sendError } from '../core/responses';
import { ctxOf } from '../core/types';

export function notFoundHandler(req: Request, res: Response): void {
  const ctx = ctxOf(req);
  ctx.outcome = 'refused';
  ctx.reason = 'ROUTE_NOT_FOUND';
  sendError(res, 404, 'ROUTE_NOT_FOUND', 'No such endpoint.');
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const ctx = ctxOf(req);
  if (err instanceof ApiError) {
    if (ctx.outcome === null) {
      ctx.outcome = err.status >= 500 ? 'error' : err.status === 401 || err.status === 403 ? 'refused' : 'allowed';
    }
    // The gate writes 'ALLOWED' before the handler runs. Once the handler has
    // thrown, that word is wrong and the error's own code is the reason.
    ctx.reason = ctx.reason === null || ctx.reason === 'ALLOWED' ? err.code : ctx.reason;
    sendError(res, err.status, err.code, err.message);
    return;
  }
  // express.json's own failures. Without this a 2 MB body answered 500, which
  // told a caller the service had broken rather than that they had sent too much.
  const bodyError = err as { type?: string; status?: number };
  if (bodyError.type === 'entity.too.large') {
    ctx.outcome = 'refused';
    ctx.reason = 'BODY_TOO_LARGE';
    sendError(res, 413, 'BODY_TOO_LARGE', 'That request body is larger than this endpoint accepts.');
    return;
  }
  if (bodyError.type === 'entity.parse.failed' || bodyError.type === 'encoding.unsupported') {
    ctx.outcome = 'refused';
    ctx.reason = 'BODY_NOT_JSON';
    sendError(res, 400, 'BODY_NOT_JSON', 'That request body is not valid JSON.');
    return;
  }

  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`[${ctx.requestId}] unhandled: ${message}\n`);
  ctx.outcome = 'error';
  ctx.reason = 'INTERNAL_ERROR';
  sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong on our side.');
}
