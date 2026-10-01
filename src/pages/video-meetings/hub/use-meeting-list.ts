import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { meetingList } from '@/services/api';
import { LIST_QUERY_KEY, LIST_TYPE, type ListKey } from './meeting-utils';

/**
 * Infinite list of meetings for one hub list. Query keys are the ones the
 * rest of the app already invalidates (upcomingList, ongoingMeetingList,
 * upcomingInvitedList, pastMeetingList).
 */
export const useMeetingList = (list: ListKey, enabled = true) => {
  const query = useInfiniteQuery({
    queryKey: [LIST_QUERY_KEY[list]],
    queryFn: ({ pageParam = 1 }) =>
      meetingList({ listType: LIST_TYPE[list], page: pageParam, limit: 25 }),
    getNextPageParam: (lastPage: any) => {
      const result = lastPage?.data?.data?.result;
      const currentPage = result?.currentPage ?? 1;
      const totalPages = result?.totalPages ?? 1;
      return currentPage < totalPages ? currentPage + 1 : undefined;
    },
    initialPageParam: 1,
    enabled,
  });

  const rows = useMemo(
    () =>
      (query.data?.pages || [])
        .flatMap((page: any) => page?.data?.data?.result?.rows || [])
        .filter(Boolean),
    [query.data],
  );

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const onIntersect = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage();
    },
    [fetchNextPage, hasNextPage, isFetchingNextPage],
  );

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    // root: viewport. Clipping by the hub's scrolling main column is applied
    // automatically, so this works inside the nested scroller.
    const observer = new IntersectionObserver(onIntersect, { threshold: 0.1 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onIntersect, rows.length]);

  return { ...query, rows, sentinelRef };
};

/** Re-render every `ms` (for countdowns, live elapsed badges, join windows). */
export const useTicker = (ms = 1000, active = true) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms, active]);
  return now;
};
