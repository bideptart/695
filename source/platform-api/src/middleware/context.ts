import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { PlatformRequest, RequestContext } from '../core/types';

export function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    const first = forwarded.split(',')[0];
    if (first) return first.trim();
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/**
 * A caller's own request id, when it looks like one. Propagating it is how a
 * trace crosses from the console to here and on to default-api. Anything that
 * is not a plain uuid or a short safe token is ignored rather than trusted: this
 * value ends up in a log line and in an audit row.
 */
const SAFE_REQUEST_ID = /^[A-Za-z0-9_.:-]{8,64}$/;

export function inboundRequestId(req: Request): string | null {
  const header = req.headers['x-request-id'];
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return SAFE_REQUEST_ID.test(trimmed) ? trimmed : null;
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const ctx: RequestContext = {
    requestId: inboundRequestId(req) ?? randomUUID(),
    ip: clientIp(req),
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 255),
    startedAt: Date.now(),
    admin: null,
    permissionKey: null,
    routeLabel: `${req.method} ${req.originalUrl.split('?')[0] ?? req.originalUrl}`,
    target: null,
    approvalUuid: null,
    approvalApprovedBy: null,
    grantUuid: null,
    breakGlass: false,
    impersonationUuid: null,
    isRead: false,
    changes: null,
    outcome: null,
    reason: null,
    auditRequired: true,
    auditWritten: false,
  };
  (req as PlatformRequest).ctx = ctx;
  res.setHeader('X-Request-Id', ctx.requestId);
  next();
}
