import { useCallback, useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { SESSION_NAME } from '@/lib/utils';
import { captainReport, resultOf, type RangeBody } from '@/services/api/analytics-api';

/**
 * What makes the Analytics pages show their figures sooner, without changing
 * a single figure.
 *
 * Measured on 19 Oct 2026: every report the pages read answers on the server
 * in 2-150 ms (tenant-api, campaign-api, captain-api, default-api's own log).
 * The waits were in the browser - a page asking which reports exist before it
 * asked for the report, the same figures fetched again on every visit once
 * five minutes had passed, and each page's code fetched only when clicked.
 */

/* ---------- answers kept for this browser tab ---------------------------- */

/* A short tag of the signed-in session, so an answer kept for one sign-in is
   never read by the next. The token itself is not stored. */
const sessionTag = (): string => {
  let token = '';
  try {
    token = localStorage.getItem(SESSION_NAME) || '';
  } catch {
    return '';
  }
  if (!token) return '';
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i += 1) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
};

const storeKey = (name: string, tag: string) => `analytics:${name}:${tag}`;

/**
 * An answer this tab already had from the server (which reports are
 * installed), with when it arrived. Used only as a starting point: the query
 * still asks again when the page loads.
 */
export const readTabAnswer = <T,>(name: string): { value: T; at: number } | undefined => {
  const tag = sessionTag();
  if (!tag) return undefined;
  try {
    const raw = sessionStorage.getItem(storeKey(name, tag));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.at !== 'number' || !('value' in parsed)) return undefined;
    return parsed as { value: T; at: number };
  } catch {
    return undefined;
  }
};

export const keepTabAnswer = (name: string, value: unknown) => {
  const tag = sessionTag();
  if (!tag) return;
  try {
    sessionStorage.setItem(storeKey(name, tag), JSON.stringify({ value, at: Date.now() }));
  } catch {
    /* a convenience only: private windows and full storage simply ask again */
  }
};

/* ---------- how long figures are kept ----------------------------------- */

const MINUTE = 60 * 1000;

/* Range reports and record lists: shown at once on a revisit within half an
   hour (and refreshed behind them when older than a minute). */
const REPORT_KEYS = [
  'analyticsPhoneReport',
  'analyticsCaptainReport',
  'analyticsPhoneSms',
  'analyticsPhoneFax',
  'analyticsPhoneCostSms',
  'analyticsPhoneMyMeetings',
  'analyticsPhoneAgentsReport',
  'analyticsCallsTable',
  'analyticsCaptainAssistants',
  'analyticsCaptainConversations',
  'analyticsCaptainKnowledge',
  'analyticsCaptainTools',
  'analyticsCaptainLeadKinds',
  'analyticsDigital',
  'analyticsPersonCalls',
  'analyticsPersonInbox',
  'analyticsPersonActivity',
  'analyticsCoachingNotes',
];

const REPORT_KEY_SET = new Set(REPORT_KEYS);

/* Lists that change rarely (people, groups, queues, which reports exist). */
const DIRECTORY_KEYS = ['analyticsLivePeople', 'analyticsPhoneDepartments', 'analyticsCapabilities', 'captainReportCapabilities'];

/* Shared with screens outside Analytics, or polled: kept longer for the
   revisit only; when they are asked again stays as each hook (or the app) set it. */
const LIVE_KEYS = ['sharedCallStats', 'callHistoryStats', 'workforce', 'analyticsSideCallbacks', 'analyticsQueueCallbacks'];

const applied = new WeakSet<QueryClient>();

/**
 * Cache rules for the Analytics queries, set once per client. A query's own
 * options still win: these fill in only what a hook left out.
 */
export const applyAnalyticsQueryDefaults = (client: QueryClient) => {
  if (applied.has(client)) return;
  applied.add(client);
  REPORT_KEYS.forEach((key) => client.setQueryDefaults([key], { gcTime: 30 * MINUTE, staleTime: MINUTE }));
  DIRECTORY_KEYS.forEach((key) => client.setQueryDefaults([key], { gcTime: 30 * MINUTE, staleTime: 5 * MINUTE }));
  LIVE_KEYS.forEach((key) => client.setQueryDefaults([key], { gcTime: 30 * MINUTE }));
};

/**
 * Keeps the figures of the previous dates on screen while the new dates load,
 * but only for the same report: a tab that switches to another report never
 * borrows the last one's numbers. `same` compares the parts of the two keys
 * that say which report it is.
 */
export const keepFiguresOf =
  (same: (previousKey: readonly unknown[]) => boolean) =>
  <T,>(previous: T | undefined, previousQuery?: { queryKey: readonly unknown[] }) =>
    previousQuery && same(previousQuery.queryKey) ? previous : undefined;

/**
 * True while any figure on screen is the previous range's, held there while
 * the new range is asked for. The layout dims the figures and says so, so a
 * held figure is never read as the new range's.
 */
export const useHoldingPreviousFigures = (client: QueryClient) => {
  const cache = client.getQueryCache();
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(onChange), [cache]);
  const snapshot = useCallback(
    () =>
      cache
        .getAll()
        .some((q) => REPORT_KEY_SET.has(String(q.queryKey[0])) && q.observers.some((o) => o.getCurrentResult().isPlaceholderData)),
    [cache],
  );
  return useSyncExternalStore(subscribe, snapshot, () => false);
};

/* ---------- figures that follow new calls without a reload -------------- */

const pad2 = (n: number) => String(n).padStart(2, '0');
/** Today in the browser's zone, as the range dropdown writes dates (YYYY-MM-DD). */
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/** How often a range that is only today is asked again: about as often as the call recorder writes (each minute). */
export const TODAY_POLL_MS = 15 * 1000;
/** A longer range that still ends today is asked again less often. */
export const OPEN_RANGE_POLL_MS = 60 * 1000;

/**
 * The refresh rules for a figure over `from`..`to` (YYYY-MM-DD). A range that
 * holds today keeps changing as calls are made, so it is asked again on a
 * timer - every 15 s for Today, every minute for a longer range ending today -
 * and when the tab is looked at again. React Query does not run the timer while
 * the tab is hidden. A range wholly in the past is left as it is.
 */
export interface LiveRefresh {
  refetchInterval?: number;
  refetchIntervalInBackground?: boolean;
  refetchOnWindowFocus?: boolean;
}
export const liveRefreshFor = (from?: string | null, to?: string | null): LiveRefresh => {
  const today = localToday();
  const f = String(from || '').slice(0, 10);
  const t = String(to || '').slice(0, 10);
  if (!f || !t || t < today || f > today) return {};
  return {
    refetchInterval: f === today ? TODAY_POLL_MS : OPEN_RANGE_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  };
};

/** The query behind a Business Phone server report (useServerReport), so a menu link can ask for it before the page opens. */
export const serverReportQuery = <T,>(capability: string, fetcher: (body: RangeBody) => Promise<any>, body: RangeBody) => ({
  queryKey: ['analyticsPhoneReport', capability, body] as const,
  queryFn: async () => resultOf<T>(await fetcher(body)),
  staleTime: 60 * 1000,
  retry: false as const,
  ...liveRefreshFor(body?.from, body?.to),
});

/** The query behind a Captain report (useCaptainRangeReport), for the same reason. */
export const captainReportQuery = <T,>(name: Parameters<typeof captainReport>[0], body: Record<string, unknown>) => ({
  queryKey: ['analyticsCaptainReport', name, body] as const,
  queryFn: async () => {
    const json = await captainReport(name, body as any);
    return (json?.data ?? json) as T;
  },
  staleTime: 60 * 1000,
  retry: 1,
});
