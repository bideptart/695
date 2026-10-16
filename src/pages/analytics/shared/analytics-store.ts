import { useCallback, useMemo } from 'react';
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
 *   { dashboards: [{ id, name, section, range, widgets: [{ id, size }] }],
 *     savedViews: [{ id, name, path, query, savedAt }],
 *     favourites: ['/analytics/phone/calls', ...] }
 *
 * `favourites` is a list of report paths (no query): the reports a person
 * starred with Favourite at the top of a report page, shown on the Overview.
 *
 * The server REPLACES the whole `settings` column on every save, so a write
 * here re-reads the record, lays only the `analytics` key onto what came back,
 * and sends the lot - the same read, merge, write the My Account screens do.
 * Nothing else in `settings` is ever dropped. `dashboards` left out means "none
 * saved yet", and the page shows the built-in defaults for the role.
 */

export type DashSection = 'phone' | 'cc' | 'captain';
export type WidgetSize = 's' | 'm' | 'l';

export interface DashboardWidget {
  id: string;
  size: WidgetSize;
}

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

export interface StoredAnalytics {
  dashboards?: Dashboard[];
  savedViews?: SavedView[];
  favourites?: string[];
}

const unwrap = (raw: any) => raw?.data?.data?.result;

const asList = <T,>(value: unknown): T[] | undefined => (Array.isArray(value) ? (value as T[]) : undefined);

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

export const useAnalyticsStore = () => {
  const queryClient = useQueryClient();
  const { data: details, isPending } = useUserDetails();

  const stored = useMemo(() => {
    const analytics = parseSettings(parseSettings((details as any)?.settings).analytics);
    return {
      dashboards: asList<Dashboard>(analytics.dashboards),
      savedViews: asList<SavedView>(analytics.savedViews) || [],
      favourites: (asList<unknown>(analytics.favourites) || []).filter((x): x is string => typeof x === 'string' && x.startsWith('/analytics')),
    };
  }, [details]);

  const save = useCallback(
    async (patch: Patch) => {
      await writeAnalytics(patch);
      invalidateUserDetails(queryClient);
    },
    [queryClient],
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
    removeView: (id: string) =>
      save((a) => ({ savedViews: (asList<SavedView>(a.savedViews) || []).filter((v) => v.id !== id) })),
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
