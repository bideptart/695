import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listReportScheduleTypes } from '@/services/api';
import { useLocation, useNavigate } from 'react-router-dom';
import { itemForPath } from '../nav';
import { useAnalyticsStore } from './analytics-store';
import { libraryKeyFor } from './library-catalogue';

/**
 * Two small things the Library promises, done once for the whole area.
 *
 * Recently used: a report the person stayed on for a moment is put first in
 * users.settings.analytics.recent (capped there). Passing through - a redirect,
 * a quick click on the way somewhere else - is not a visit, and the same
 * report twice in a row is not written twice.
 *
 * Default views: a report page opened without filters of its own (the menu
 * link, the header search) opens with the saved view the person chose as its
 * default. A page opened with any query - a saved view, a copied link, a
 * filter already set - is left exactly as it was asked for.
 */

const DWELL_MS = 1500;

export const LibraryHooks = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const store = useAnalyticsStore();
  const key = libraryKeyFor(pathname, search);
  const first = store.recent[0];

  useEffect(() => {
    if (store.loading || !key || key === first) return undefined;
    const id = window.setTimeout(() => {
      store.recordVisit(key).catch(() => undefined);
    }, DWELL_MS);
    return () => window.clearTimeout(id);
  }, [key, first, store.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const item = itemForPath(pathname);
  const viewId = item?.product && item.path === pathname ? store.defaultViews[pathname] : undefined;
  const view = viewId ? store.savedViews.find((v) => v.id === viewId) : undefined;
  useEffect(() => {
    if (search || !view || !view.query || view.path !== pathname) return;
    navigate(`${pathname}?${view.query}`, { replace: true });
  }, [pathname, search, view?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
};

/* The server's report types a schedule may use (default-api types route). */
export const useScheduleTypes = (enabled: boolean) => {
  const { data } = useQuery({
    queryKey: ['reportScheduleTypes'],
    queryFn: listReportScheduleTypes,
    staleTime: 60 * 60 * 1000,
    enabled,
  });
  return useMemo(() => {
    const rows = (data as any)?.data?.data?.result;
    const list: { value: string; label: string }[] = Array.isArray(rows) ? rows : [];
    return new Map(list.map((r) => [String(r.value), String(r.label || r.value)]));
  }, [data]);
};

