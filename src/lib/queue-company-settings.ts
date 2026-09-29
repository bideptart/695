/* The company-wide queue settings section (`queue` in company_settings).
 *
 * One key today: how long a person whose last browser session dropped keeps
 * their duty before the queues sign them out. The section is saved whole,
 * so a save must start from what is stored and change only its own key -
 * another screen may own other keys in the same section tomorrow. */

export const QUEUE_SECTION = 'queue';

export const GRACE_RANGE = { min: 15, max: 86400, default: 60 };

export interface QueueCompanySettings {
  /* Seconds; null = not set, the platform default (60) applies. */
  disconnect_grace_seconds: number | null;
  /* The three campaign limits the dialler reads from this same section (it is
     the one section the gateway mirrors to campaign-api, which has no MySQL).
     null = not set. */
  campaign_max_lines?: number | null;
  campaign_total_lines?: number | null;
  cross_campaign_attempt_cap?: number | null;
  cross_campaign_attempt_window?: AttemptWindow | null;
}

/* ── Campaign limits ───────────────────────────────────────────────────────
 * campaign_max_lines            the most lines ALL of a company's campaigns may
 *                               each hold; unset = the platform default (200).
 * cross_campaign_attempt_cap    the most times one PERSON may be called across
 *                               every campaign in a window; unset or 0 = off.
 * cross_campaign_attempt_window the window that cap counts over, judged in the
 *                               called person's own timezone. */
export type AttemptWindow = 'day' | 'week' | 'month';
export const ATTEMPT_WINDOWS: AttemptWindow[] = ['day', 'week', 'month'];
export const LINES_RANGE = { min: 1, max: 500, default: 200 };
export const ATTEMPT_CAP_RANGE = { min: 1, max: 50 };

const wholeInRange = (raw: unknown, min: number, max: number): number | null => {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(min, Math.min(max, Math.round(n)));
};

/* All of the company's campaigns together. null = off. This is what stops
   outbound taking every line and starving the same company's inbound queue. */
export const readTotalLines = (raw: unknown): number | null =>
  wholeInRange((raw as any)?.campaign_total_lines, LINES_RANGE.min, LINES_RANGE.max);

export const readMaxLines = (raw: unknown): number | null =>
  wholeInRange((raw as any)?.campaign_max_lines, LINES_RANGE.min, LINES_RANGE.max);

/* null means OFF - the dialler treats 0 and absent alike. */
export const readAttemptCap = (raw: unknown): number | null =>
  wholeInRange((raw as any)?.cross_campaign_attempt_cap, ATTEMPT_CAP_RANGE.min, ATTEMPT_CAP_RANGE.max);

export const readAttemptWindow = (raw: unknown): AttemptWindow => {
  const w = String((raw as any)?.cross_campaign_attempt_window || '').toLowerCase();
  return (ATTEMPT_WINDOWS as string[]).includes(w) ? (w as AttemptWindow) : 'day';
};

/* Whatever the section holds, read as a number of seconds or null. */
export const readGraceSeconds = (raw: unknown): number | null => {
  const value = (raw as any)?.disconnect_grace_seconds;
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(GRACE_RANGE.min, Math.min(GRACE_RANGE.max, Math.round(n)));
};

/* The section to save: everything already stored, with only the grace changed. */
export const mergeQueueSettings = (
  existing: unknown,
  patch: Partial<QueueCompanySettings>,
): Record<string, unknown> => {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  if ('disconnect_grace_seconds' in patch) {
    base.disconnect_grace_seconds = readGraceSeconds({
      disconnect_grace_seconds: patch.disconnect_grace_seconds,
    });
  }
  /* Each key is touched only when the patch names it, so the grace card and
     the limits card can never overwrite each other's values. */
  if ('campaign_max_lines' in patch) base.campaign_max_lines = readMaxLines(patch);
  if ('campaign_total_lines' in patch) base.campaign_total_lines = readTotalLines(patch);
  if ('cross_campaign_attempt_cap' in patch) base.cross_campaign_attempt_cap = readAttemptCap(patch);
  if ('cross_campaign_attempt_window' in patch) {
    base.cross_campaign_attempt_window = readAttemptWindow(patch);
  }
  return base;
};

/* "1 minute", "2 minutes 30 seconds", "45 seconds". */
export const describeGrace = (seconds: number | null): string => {
  const s = seconds ?? GRACE_RANGE.default;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const parts: string[] = [];
  if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
  if (rest || !m) parts.push(`${rest} second${rest === 1 ? '' : 's'}`);
  return parts.join(' ');
};
