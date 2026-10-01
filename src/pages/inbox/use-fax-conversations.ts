import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import {
  faxUnreadTotalOf,
  newFaxSince,
  newFaxText,
  seeFaxUnread,
  type FaxUnreadSeen,
} from '@/lib/fax-thread';
import { faxToNumberList } from '@/services/api';

/**
 * The conversations of one fax line, and how many faxes in them are unread.
 *
 * Two places read this - the list of conversations, and the Fax tab's total -
 * and both go through here so they share one request and one cached answer.
 * The key is the one the list has always used, so everything that already
 * invalidates `faxToNumberList` (sending a fax, for one) still reaches it.
 *
 * There is no push for fax in this round (docs/FAX-V2-CONTRACT.md, section 3):
 * a new fax is found by asking again. `useFaxUnreadWatch` below does the asking.
 */

/* How often the list is asked for while the Fax tab is showing. */
const FAX_LIST_REFRESH_MS = 30_000;

const NO_ROWS: any[] = [];

/* The list has always sent the number with its plus sign; the key must be the
   same whoever builds it or the two readers would each fetch their own copy. */
const withPlus = (number?: string) => {
  if (!number) return number;
  return number.includes('+') ? number : `+${number}`;
};

export const faxConversationsKey = (faxLine?: string) =>
  ['faxToNumberList', { fromVirtualNumber: withPlus(faxLine), page: 1, limit: 25 }] as const;

/* Outside the hook so it is the same function on every render: react-query
   re-runs a `select` whose identity changed, and would hand back a new object
   - and re-render every reader - on each one. */
const readConversations = (response: any) => {
  const result = response?.data?.data?.result;
  const rows: any[] = Array.isArray(result?.rows) ? result.rows : NO_ROWS;
  return { rows, unreadTotal: faxUnreadTotalOf(result, rows) };
};

export const useFaxConversations = (
  faxLine?: string,
  { enabled = true, refreshEvery = 0 }: { enabled?: boolean; refreshEvery?: number } = {},
) => {
  const { data, isLoading, refetch } = useQuery({
    queryKey: faxConversationsKey(faxLine),
    queryFn: ({ queryKey }) => faxToNumberList(queryKey[1]),
    select: readConversations,
    enabled: Boolean(faxLine) && enabled,
    /* Stops by itself while the browser tab is in the background. */
    refetchInterval: refreshEvery > 0 ? refreshEvery : false,
  });

  return {
    conversations: data?.rows ?? NO_ROWS,
    unreadTotal: data?.unreadTotal ?? 0,
    /* False until the server has answered once for this fax line. */
    hasAnswer: data !== undefined,
    isLoading,
    refetch,
  };
};

/**
 * Keeps the unread counts current while the Inbox is open, and says so once
 * when a fax arrives. Returns the total for the Fax tab.
 *
 * Mounted once, by the Inbox's side column, which is there on both tabs:
 *
 *   - while the Fax tab is showing, the list is asked for every 30 seconds;
 *   - on either tab, it is asked for when the window is come back to, so the
 *     number on the Fax tab is right when somebody returns to the page.
 */
export const useFaxUnreadWatch = (
  faxLine?: string,
  { enabled = true, showing = false }: { enabled?: boolean; showing?: boolean } = {},
) => {
  const { conversations, unreadTotal, hasAnswer, refetch } = useFaxConversations(faxLine, {
    enabled,
    refreshEvery: showing ? FAX_LIST_REFRESH_MS : 0,
  });

  const canAsk = Boolean(faxLine) && enabled;
  useEffect(() => {
    if (!canAsk) return;

    /* The app turns react-query's own refetch-on-focus off for every query
       (App.tsx), and that one only listens for the tab becoming visible in any
       case - coming back from another window does not count. Both are listened
       for here. `cancelRefetch: false` joins a request already under way
       rather than starting a second, since the two events often arrive together. */
    const ask = () => {
      if (document.visibilityState === 'hidden') return;
      refetch({ cancelRefetch: false });
    };
    window.addEventListener('focus', ask);
    document.addEventListener('visibilitychange', ask);
    return () => {
      window.removeEventListener('focus', ask);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [canAsk, refetch]);

  /* What the counts were at the last answer. Null until the first one, which
     is how the faxes already waiting when the page opened are not announced.
     Only a real answer counts: a request that failed has no counts, and
     reading that as "none unread" would announce every waiting fax as new the
     moment a later request got through. */
  const seenRef = useRef<FaxUnreadSeen | null>(null);
  useEffect(() => {
    if (!faxLine || !hasAnswer) return;

    const now = seeFaxUnread(faxLine, conversations, unreadTotal);
    const arrived = newFaxSince(seenRef.current, now, conversations);
    seenRef.current = now;
    /* `handleAlert` replaces whatever toast is up, so several faxes found in
       one answer are still one announcement. */
    if (arrived) handleAlert({ type: 'info', text: newFaxText(arrived.from) });
  }, [conversations, faxLine, hasAnswer, unreadTotal]);

  return unreadTotal;
};
