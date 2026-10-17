import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';

/**
 * The answer an older screen on this page already fetched, read from the
 * shared react-query cache by its key prefix - so a headline row above that
 * screen shows exactly what the screen shows (its dates, page and filters)
 * without sending a request of its own.
 *
 * The query the screen is showing now (one with an observer) wins; when the
 * screen is not mounted, the newest answer stands in.
 */
export const useCachedAnswer = (prefix: QueryKey) => {
  const client = useQueryClient();
  const cache = client.getQueryCache();
  const prefixText = JSON.stringify(prefix);
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(onChange), [cache]);
  const snapshot = useCallback(() => {
    let hash = '';
    let rank = -1;
    let at = 0;
    for (const q of cache.findAll({ queryKey: JSON.parse(prefixText) })) {
      if (q.state.status !== 'success') continue;
      const r = (q.getObserversCount() > 0 ? 1e15 : 0) + q.state.dataUpdatedAt;
      if (r > rank) {
        rank = r;
        hash = q.queryHash;
        at = q.state.dataUpdatedAt;
      }
    }
    return hash ? `${at}|${hash}` : '';
  }, [cache, prefixText]);
  const key = useSyncExternalStore(subscribe, snapshot, snapshot);
  return useMemo(() => {
    if (!key) return null;
    const query = cache.get(key.slice(key.indexOf('|') + 1));
    return query ? { queryKey: query.queryKey, data: query.state.data as any } : null;
  }, [key, cache]);
};
