// Small helpers shared by the five PA-6 modules.

import type { Request } from 'express';
import { ctxOf } from '../../core/types';
import { findApproval } from '../../services/approvals';

/**
 * The second person on a two-person action. The gate has already spent the
 * approval by the time a handler runs, so this reads who decided it.
 */
export async function approverUuid(req: Request): Promise<string | null> {
  const approvalUuid = ctxOf(req).approvalUuid;
  if (approvalUuid === null) return null;
  const approval = await findApproval(approvalUuid);
  return approval?.decided_by ?? null;
}

/** A query parameter that is a date, or now. */
export function dateParam(value: unknown, fallback: Date = new Date()): Date {
  if (typeof value !== 'string' || value.trim().length === 0) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

/** A YYYY-MM-DD string, which is what every dated price and cost row is keyed by. */
export function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** An environment switch that is off unless it is deliberately set to "on". */
export function envSwitchOn(name: string): boolean {
  return (process.env[name] ?? '').trim().toLowerCase() === 'on';
}
