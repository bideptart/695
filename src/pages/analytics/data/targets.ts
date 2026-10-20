import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSection } from '@/lib/company-settings-api';

/**
 * The company's Analytics targets: the goals and thresholds the pages judge
 * figures against (call quality, Captain, workforce, the near-goal band).
 *
 * Stored company-wide in the `analytics_targets` section of the tenant
 * company-settings store (POST /api/tenant/user/company-settings/get|save).
 * Everyone signed in may read it; only the account owner (ADMIN) may save it.
 * Edited on Analytics › Settings › Targets & settings.
 *
 * A section nobody has saved is a 404 there, which reads as "the defaults".
 * Every stored value is checked against its bounds; one that is missing or out
 * of range falls back to its default on its own, so a bad key never breaks a page.
 *
 * Per-queue service-level goals and the short-abandon floor are NOT here: they
 * belong to each queue (src/lib/queue-service-target.ts).
 */

export type AnalyticsTargets = {
  adherenceGoalPct: number;
  outOfAdherenceMinutes: number;
  occupancyTargetPct: number;
  captainSolvedGoalPct: number;
  mosGood: number;
  mosPoor: number;
  /** Points under a goal that still show amber ("near goal"); further under is red. */
  nearGoalPts: number;
};

export const ANALYTICS_TARGET_DEFAULTS: AnalyticsTargets = {
  adherenceGoalPct: 90,
  outOfAdherenceMinutes: 5,
  occupancyTargetPct: 85,
  captainSolvedGoalPct: 60,
  mosGood: 4.0,
  mosPoor: 3.6,
  nearGoalPts: 8,
};

export type TargetKey = keyof AnalyticsTargets;

/** Allowed range and step of every target; the settings screen and the reader share it. */
export const ANALYTICS_TARGET_LIMITS: Record<TargetKey, { min: number; max: number; step: number }> = {
  adherenceGoalPct: { min: 50, max: 100, step: 1 },
  outOfAdherenceMinutes: { min: 1, max: 60, step: 1 },
  occupancyTargetPct: { min: 50, max: 100, step: 1 },
  captainSolvedGoalPct: { min: 1, max: 100, step: 1 },
  mosGood: { min: 1, max: 4.5, step: 0.1 },
  mosPoor: { min: 1, max: 4.5, step: 0.1 },
  nearGoalPts: { min: 1, max: 30, step: 1 },
};

export const ANALYTICS_TARGETS_SECTION = 'analytics_targets';
export const ANALYTICS_TARGETS_QUERY_KEY = ['companySettingsSection', ANALYTICS_TARGETS_SECTION] as const;

const decimalsOf = (step: number) => (String(step).split('.')[1] || '').length;

/** A value as stored: inside its bounds and rounded to its step, else null. */
export const checkTarget = (key: TargetKey, value: unknown): number | null => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  const { min, max, step } = ANALYTICS_TARGET_LIMITS[key];
  if (n < min || n > max) return null;
  return Number(n.toFixed(decimalsOf(step)));
};

/** Stored settings merged over the defaults, key by key. */
export const readAnalyticsTargets = (stored: unknown): AnalyticsTargets => {
  const raw = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const out = { ...ANALYTICS_TARGET_DEFAULTS };
  (Object.keys(ANALYTICS_TARGET_DEFAULTS) as TargetKey[]).forEach((key) => {
    const v = checkTarget(key, raw[key]);
    if (v !== null) out[key] = v;
  });
  /* Good must sit above poor; a pair that crosses is not a rule, so both fall back. */
  if (out.mosPoor >= out.mosGood) {
    out.mosGood = ANALYTICS_TARGET_DEFAULTS.mosGood;
    out.mosPoor = ANALYTICS_TARGET_DEFAULTS.mosPoor;
  }
  return out;
};

/** On goal, near it (within the near-goal band) or below it. */
export const goalTone = (
  value: number | null | undefined,
  goal: number | null | undefined,
  nearPts: number = ANALYTICS_TARGET_DEFAULTS.nearGoalPts,
): '' | 'good' | 'warn' | 'crit' =>
  value == null || goal == null || !Number.isFinite(value) ? '' : value >= goal ? 'good' : value >= goal - nearPts ? 'warn' : 'crit';

/** A MOS score rated against the company's thresholds. */
export const mosTone = (mos: number, t: Pick<AnalyticsTargets, 'mosGood' | 'mosPoor'>): 'good' | 'warn' | 'crit' =>
  mos < t.mosPoor ? 'crit' : mos < t.mosGood ? 'warn' : 'good';

export const fetchAnalyticsTargetsSection = async () => {
  const row = await getSection(ANALYTICS_TARGETS_SECTION);
  /* A row for some other section is not ours (a server or mock that ignores the name). */
  if (row && (row as any).section && (row as any).section !== ANALYTICS_TARGETS_SECTION) return null;
  return row;
};

/**
 * The company's targets, merged over the defaults. `ready` is false only while
 * the first read is in flight; a failed read leaves the defaults standing.
 */
export const useAnalyticsTargets = (): {
  targets: AnalyticsTargets;
  ready: boolean;
  /** What is stored (before defaults), for the settings screen. */
  stored: Record<string, unknown> | null;
  version: number | undefined;
  failed: boolean;
} => {
  const q = useQuery({
    queryKey: ANALYTICS_TARGETS_QUERY_KEY,
    queryFn: fetchAnalyticsTargetsSection,
    /* A company that never saved targets answers 404 (read as null: the
       defaults). That answer is kept for the session instead of asked again
       on every page; saving the targets invalidates it, which asks again. */
    staleTime: (query) => (query.state.data === null ? Infinity : 5 * 60 * 1000),
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const stored = (q.data?.settings && typeof q.data.settings === 'object' ? q.data.settings : null) as Record<string, unknown> | null;
  const targets = useMemo(() => readAnalyticsTargets(stored), [stored]);
  return {
    targets,
    ready: !q.isPending,
    stored,
    version: typeof q.data?.version === 'number' ? q.data.version : undefined,
    failed: q.isError,
  };
};
