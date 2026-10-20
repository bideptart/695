import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useUserDetails, invalidateUserDetails } from '@/hooks/use-user-details';
import { getUserDetails, updateUserSettings } from '@/services/api';
import { decideRetry, conflictVersionFrom, sendableRecordVersion } from '@/lib/account-concurrency';
import { parseSettings } from '@/pages/settings/general/preferences-payload';

/**
 * A person's own Analytics dashboards and saved views.
 *
 * They live on the person's account, in `users.settings.analytics`:
 *
 *   { dashboards: [{ id, name, section, range, widgets: [{ id, size, w, h }] }],
 *     savedViews: [{ id, name, path, query, savedAt }],
 *     favourites: ['/analytics/phone/calls', ...],
 *     recent: ['/analytics/phone/calls', '/analytics/library?report=daily-trend', ...],
 *     exports: [{ id, name, path, query, file, rows, at }],
 *     defaultViews: { '/analytics/phone/calls': 'view-…' } }
 *
 * `favourites` is a list of report keys: the reports a person starred with
 * Favourite, shown on the Overview and in the Library. A key is a report
 * page's path (no query), or `/analytics/library?report=<id>` for one of the
 * table reports the Library opens itself.
 *
 * `recent` is the same kind of key for the last reports this person opened,
 * newest first and capped, so the Library can offer "Recently used".
 * `exports` lists the CSV files this person exported (they are made in the
 * browser, so no server keeps a history of them), newest first and capped.
 * `defaultViews` names, per report page, the saved view that page opens with
 * when it is opened without filters of its own.
 *
 * The server REPLACES the whole `settings` column on every save, so a write
 * here re-reads the record, lays only the `analytics` key onto what came back,
 * and sends the lot - the same read, merge, write the My Account screens do.
 * Nothing else in `settings` is ever dropped. `dashboards` left out means "none
 * saved yet", and the page shows the built-in defaults for the role.
 */

export type DashSection = 'phone' | 'cc' | 'captain' | 'wfm';
export type WidgetSize = 's' | 'm' | 'l';

/**
 * One widget on a board. The board is a flow layout on a 12-column grid: the
 * widgets fill the grid left to right, top to bottom, in the order of the
 * list, so the order IS the position. `w` is the width in columns (1-12) and
 * `h` the height in row units (DASH_ROW px each, DASH_GAP apart).
 *
 * Boards saved before widgets could be resized have only `size`; they still
 * load: `size` gives the width (s 3, m 6, l 12) and the widget's own default
 * gives the height. A save writes `w` and `h`, and keeps `size` (the nearest
 * of the three) so an older copy of the app still draws the board.
 */
export interface DashboardWidget {
  id: string;
  size: WidgetSize;
  w?: number;
  h?: number;
}

export const DASH_COLS = 12;
/** Height of one row unit, and the gap between rows and columns, in px. */
export const DASH_ROW = 40;
export const DASH_GAP = 12;

/** The width an old S / M / L widget had. */
export const SIZE_TO_W: Record<WidgetSize, number> = { s: 3, m: 6, l: 12 };

/** The S / M / L an older copy of the app should use for a width. */
export const wToSize = (w: number): WidgetSize => (w <= 4 ? 's' : w <= 8 ? 'm' : 'l');

/** A whole number within [lo, hi], or undefined when the value is not a usable number. */
export const clampInt = (value: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.min(hi, Math.max(lo, Math.round(n)));
};

export interface Dashboard {
  id: string;
  name: string;
  section: DashSection;
  range: 'today' | 'yesterday' | '7d' | '30d';
  widgets: DashboardWidget[];
}

export interface SavedView {
  id: string;
  name: string;
  /** Path of the page, without the query. */
  path: string;
  /** The query string as it was, without the leading "?". */
  query: string;
  savedAt: string;
}

/** One CSV file this person exported from an Analytics page. */
export interface ExportRecord {
  id: string;
  /** The report's name as the page called it. */
  name: string;
  path: string;
  /** The page's query when it was exported, without the leading "?". */
  query: string;
  file: string;
  rows: number;
  at: string;
}

export interface StoredAnalytics {
  dashboards?: Dashboard[];
  savedViews?: SavedView[];
  favourites?: string[];
  recent?: string[];
  exports?: ExportRecord[];
  defaultViews?: Record<string, string>;
}

export const RECENT_CAP = 8;
export const EXPORTS_CAP = 20;

const unwrap = (raw: any) => raw?.data?.data?.result;

const asList = <T,>(value: unknown): T[] | undefined => (Array.isArray(value) ? (value as T[]) : undefined);

const asMap = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
};

const isExport = (x: any): x is ExportRecord =>
  Boolean(x) && typeof x.id === 'string' && typeof x.path === 'string' && typeof x.at === 'string';

/* Writes run one after another: two quick saves must not both read the same
   record and have the second put the first back. */
let queue: Promise<unknown> = Promise.resolve();

type Patch = Partial<StoredAnalytics> | ((current: StoredAnalytics) => Partial<StoredAnalytics>);

const writeAnalytics = (patch: Patch): Promise<void> => {
  const run = async () => {
    let fresh = unwrap(await getUserDetails());
    if (!fresh) throw new Error('Your account could not be read, so nothing was saved.');
    let version = sendableRecordVersion(fresh);
    let attempts = 0;
    for (;;) {
      attempts += 1;
      const settings = parseSettings(fresh.settings ?? fresh.user_info?.settings);
      const analytics = parseSettings(settings.analytics);
      const body = {
        key: 'settings',
        value: {
            ...settings,
            analytics: { ...analytics, ...(typeof patch === 'function' ? patch(analytics as StoredAnalytics) : patch) },
          },
        ...(version ? { if_updated_at: version } : {}),
      };
      try {
        await updateUserSettings(body);
        return;
      } catch (error: any) {
        const decision = decideRetry(error, attempts);
        if (!decision.retry) throw error;
        if (decision.dropVersion) {
          version = null;
          continue;
        }
        fresh = unwrap(await getUserDetails());
        if (!fresh) throw error;
        version = conflictVersionFrom(error) ?? sendableRecordVersion(fresh);
      }
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
};

/* Recently used, batched. Each report opened used to cost a full account
   write (read the record, write it, read it twice more to refresh), so a
   person clicking through five reports made twenty requests. Visits are now
   held here, shown at once (merged over what the account holds) and written
   in one go once the person settles on a page for a few seconds, or when the
   tab is hidden. */
const VISIT_FLUSH_MS = 3000;
let pendingVisits: string[] = [];
let visitTimer: number | undefined;
let visitSave: ((patch: Patch) => Promise<void>) | null = null;
const visitListeners = new Set<() => void>();
const notifyVisits = () => visitListeners.forEach((fn) => fn());
const subscribeVisits = (fn: () => void) => {
  visitListeners.add(fn);
  return () => visitListeners.delete(fn);
};
const pendingSnapshot = () => pendingVisits;

const flushVisits = (): Promise<void> => {
  if (visitTimer !== undefined) window.clearTimeout(visitTimer);
  visitTimer = undefined;
  const keys = pendingVisits;
  const save = visitSave;
  if (!keys.length || !save) return Promise.resolve();
  return save((a) => {
    const list = (asList<unknown>(a.recent) || []).filter((x): x is string => typeof x === 'string' && !keys.includes(x));
    return { recent: [...keys, ...list].slice(0, RECENT_CAP) };
  });
  /* The list is kept after the write: merged over the account's own list it
     changes nothing, and dropping it would flash the older order back until
     the account is read again. */
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushVisits().catch(() => undefined);
  });
}

export const useAnalyticsStore = () => {
  const queryClient = useQueryClient();
  const { data: details, isPending } = useUserDetails();

  const stored = useMemo(() => {
    const analytics = parseSettings(parseSettings((details as any)?.settings).analytics);
    return {
      dashboards: asList<Dashboard>(analytics.dashboards),
      savedViews: asList<SavedView>(analytics.savedViews) || [],
      favourites: (asList<unknown>(analytics.favourites) || []).filter((x): x is string => typeof x === 'string' && x.startsWith('/analytics')),
      recent: (asList<unknown>(analytics.recent) || []).filter((x): x is string => typeof x === 'string' && x.startsWith('/analytics')),
      exports: (asList<unknown>(analytics.exports) || []).filter(isExport),
      defaultViews: asMap(analytics.defaultViews),
    };
  }, [details]);

  const save = useCallback(
    async (patch: Patch) => {
      await writeAnalytics(patch);
      invalidateUserDetails(queryClient);
    },
    [queryClient],
  );
  visitSave = save;
  const pending = useSyncExternalStore(subscribeVisits, pendingSnapshot, pendingSnapshot);
  const recent = useMemo(
    () => (pending.length ? [...pending, ...stored.recent.filter((k) => !pending.includes(k))].slice(0, RECENT_CAP) : stored.recent),
    [pending, stored.recent],
  );

  return {
    loading: isPending,
    /** undefined until the person saves their own; the page then shows the defaults. */
    dashboards: stored.dashboards,
    savedViews: stored.savedViews,
    saveDashboards: (dashboards: Dashboard[]) => save({ dashboards }),
    /* Added to and removed from the list as it is on the account right now. */
    addView: (view: SavedView) =>
      save((a) => ({ savedViews: [...(asList<SavedView>(a.savedViews) || []), view] })),
    /* Deleting a view also stops it being any report's default. */
    removeView: (id: string) =>
      save((a) => {
        const defaults = asMap(a.defaultViews);
        return {
          savedViews: (asList<SavedView>(a.savedViews) || []).filter((v) => v.id !== id),
          defaultViews: Object.fromEntries(Object.entries(defaults).filter(([, viewId]) => viewId !== id)),
        };
      }),
    renameView: (id: string, name: string) =>
      save((a) => ({ savedViews: (asList<SavedView>(a.savedViews) || []).map((v) => (v.id === id ? { ...v, name } : v)) })),
    defaultViews: stored.defaultViews,
    /** The view a report page opens with when it has no filters of its own; null clears it. */
    setDefaultView: (path: string, id: string | null) =>
      save((a) => {
        const next = { ...asMap(a.defaultViews) };
        if (id) next[path] = id;
        else delete next[path];
        return { defaultViews: next };
      }),
    recent,
    /* Newest first, each report once, capped; written in a batch (above). */
    recordVisit: (key: string): Promise<void> => {
      pendingVisits = [key, ...pendingVisits.filter((k) => k !== key)].slice(0, RECENT_CAP);
      notifyVisits();
      if (visitTimer !== undefined) window.clearTimeout(visitTimer);
      visitTimer = window.setTimeout(() => {
        flushVisits().catch(() => undefined);
      }, VISIT_FLUSH_MS);
      return Promise.resolve();
    },
    exports: stored.exports,
    recordExport: (record: ExportRecord) =>
      save((a) => ({ exports: [record, ...(asList<unknown>(a.exports) || []).filter(isExport)].slice(0, EXPORTS_CAP) })),
    removeExport: (id: string) =>
      save((a) => ({ exports: (asList<unknown>(a.exports) || []).filter(isExport).filter((x) => x.id !== id) })),
    clearExports: () => save({ exports: [] }),
    favourites: stored.favourites,
    /* Starred or un-starred against the list as it is on the account right now. */
    setFavourite: (path: string, on: boolean) =>
      save((a) => {
        const list = (asList<string>(a.favourites) || []).filter((x) => typeof x === 'string' && x !== path);
        return { favourites: on ? [...list, path] : list };
      }),
  };
};

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
