// Per-route rate limits, in this process, with no new dependency.
//
// Two kinds of endpoint need one. Sign-in and the passcode step, because they
// are the only routes an unauthenticated caller can reach and they are where
// somebody guesses a password. And the report, export and import endpoints,
// because each one can read a large slice of the platform and a handful at once
// is the reporting fan-out that pack scenario L1 names as the most likely way
// to take the phone system down.
//
// IN THIS PROCESS ONLY. A second instance has its own counters, so the real
// limit is the configured one times the number of instances. That is a known
// limit, written down rather than discovered: a shared counter needs Redis, and
// this service has no Redis. The per-instance limit is still the difference
// between a thousand guesses a minute and ten.

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { sendError } from '../core/responses';
import { clientIp } from './context';
import { ctxOf } from '../core/types';

export type RateLimitKind = 'auth' | 'expensive';

export interface RateLimitRule {
  /** How many requests are allowed in the window. */
  max: number;
  /** The window, in milliseconds. */
  windowMs: number;
  /** Why this route is limited, printed in the refusal so it is never a mystery. */
  reason: string;
}

/**
 * Read at request time, not at module load, so the limits can be configured
 * without a rebuild and a test can tighten them for one case.
 */
export function limitsFor(kind: RateLimitKind): RateLimitRule {
  if (kind === 'auth') {
    return {
      max: Number(process.env['RATE_LIMIT_AUTH_MAX'] ?? 10),
      windowMs: Number(process.env['RATE_LIMIT_AUTH_WINDOW_MS'] ?? 60_000),
      reason: 'Sign-in attempts are limited so a password cannot be guessed quickly.',
    };
  }
  return {
    max: Number(process.env['RATE_LIMIT_REPORT_MAX'] ?? 20),
    windowMs: Number(process.env['RATE_LIMIT_REPORT_WINDOW_MS'] ?? 60_000),
    reason: 'Reports and exports are limited so a handful at once cannot slow the database.',
  };
}

interface Counter {
  count: number;
  resetAt: number;
}

const counters = new Map<string, Counter>();

/** Drops counters nobody has touched since their window ended. */
function sweep(now: number): void {
  if (counters.size < 5000) return;
  for (const [key, counter] of counters) {
    if (counter.resetAt <= now) counters.delete(key);
  }
}

/** For tests: forgets every counter. */
export function resetRateLimitsForTests(): void {
  counters.clear();
}

export function rateLimitDisabled(): boolean {
  return (process.env['RATE_LIMIT'] ?? '').toLowerCase() === 'off';
}

/**
 * The key is the caller's address plus the route label, so one noisy address
 * cannot exhaust everybody else's allowance on a different route. For a signed
 * in caller the administrator's uuid is used instead, because a shared office
 * address would otherwise make one person's exports everybody's problem.
 */
function keyFor(req: Request, label: string): string {
  const ctx = ctxOf(req);
  const who = ctx.admin?.uuid ?? clientIp(req);
  return `${label}|${who}`;
}

export function rateLimit(label: string, kind: RateLimitKind): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (rateLimitDisabled()) {
      next();
      return;
    }
    const rule = limitsFor(kind);
    const now = Date.now();
    sweep(now);
    const key = keyFor(req, label);
    const existing = counters.get(key);

    if (existing === undefined || existing.resetAt <= now) {
      counters.set(key, { count: 1, resetAt: now + rule.windowMs });
      res.setHeader('X-RateLimit-Limit', String(rule.max));
      res.setHeader('X-RateLimit-Remaining', String(rule.max - 1));
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > rule.max) {
      const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      const ctx = ctxOf(req);
      ctx.outcome = 'refused';
      ctx.reason = 'RATE_LIMITED';
      res.setHeader('Retry-After', String(retryAfter));
      res.setHeader('X-RateLimit-Limit', String(rule.max));
      res.setHeader('X-RateLimit-Remaining', '0');
      sendError(
        res,
        429,
        'RATE_LIMITED',
        `Too many requests. ${rule.reason} Try again in ${String(retryAfter)} seconds.`,
      );
      return;
    }

    res.setHeader('X-RateLimit-Limit', String(rule.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, rule.max - existing.count)));
    next();
  };
}

/**
 * Which routes carry which limit, by full path. Kept here rather than on each
 * route so the whole list can be read at once, and so a test can assert that
 * every authentication route and every export route is on it.
 */
export const RATE_LIMITED_ROUTES: Readonly<Record<string, RateLimitKind>> = Object.freeze({
  'POST /auth/login': 'auth',
  'POST /auth/mfa/verify': 'auth',
  'POST /auth/mfa/activate': 'auth',
  'POST /auth/reauth': 'auth',
  'POST /identity/admins/accept-invite': 'auth',
  'POST /impersonation/redeem': 'auth',

  'GET /reports/export': 'expensive',
  'GET /reports/export-pii': 'expensive',
  'POST /reports/run': 'expensive',
  'POST /reports/schedules/tick': 'expensive',
  'GET /reports/dashboard': 'expensive',
  'GET /audit': 'expensive',
  'GET /audit/chain': 'expensive',
  'POST /rollups/collect': 'expensive',
  'POST /rates/imports': 'expensive',
  'POST /pricebook/did/import': 'expensive',
  'POST /compliance/registry/import': 'expensive',
  'POST /invoices/runs': 'expensive',
  'POST /compliance/dsr/export': 'expensive',
  'GET /support/calls/:call_uuid/trace': 'expensive',
  'GET /support/companies/:uuid/360': 'expensive',
  'POST /support/companies/:uuid/diagnose': 'expensive',
});

/** The middleware for one route, or nothing when that route is not limited. */
export function rateLimitFor(label: string): RequestHandler | null {
  const kind = RATE_LIMITED_ROUTES[label];
  return kind === undefined ? null : rateLimit(label, kind);
}
