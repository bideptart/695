import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import {
  faxListBody,
  faxUnreadTotalOf,
  newFaxSince,
  seeFaxUnread,
  type FaxUnreadSeen,
} from '@/lib/fax-thread';
import { newestFaxIdOf } from '@/lib/fax-arrival';
import { faxToNumberList, getFaxListQuiet } from '@/services/api';
import { faxAnnouncer } from '@/hooks/use-fax-arrival-push';

/**
 * The conversations of one fax line, and how many faxes in them are unread.
 *
 * Two places read this - the list of conversations, and the Fax tab's total -
 * and both go through here so they share one request and one cached answer.
 * The key is the one the list has always used, so everything that already
 * invalidates `faxToNumberList` (sending a fax, for one) still reaches it.
 *
 * A new fax is found by asking again. `useFaxUnreadWatch` below does the asking
 * every 30 seconds; since the third round the server also says so over the
 * socket, and hooks/use-fax-arrival-push.ts asks at once when it does. The
 * 30-second refresh stays as the fallback for a tab whose socket is down.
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
    if (!arrived) return;

    /* The push may already have said so - or may be about to. Both go through
       the one announcer, which knows a fax by its id (lib/fax-arrival.ts). The
       list of conversations does not say which fax arrived, so the
       conversation's received faxes are asked for - with `peek`, which reads
       without marking anything read - and the newest one's id goes with the
       report. If that cannot be read the report goes without an id and is
       matched by its sender instead. `handleAlert` replaces whatever toast is
       up, so several faxes found in one answer are still one announcement. */
    /* Not called off when the list changes again or the Inbox is left: the
       fax did arrive, and the next answer is often only this one being read. */
    const announce = async () => {
      let faxId = '';
      if (arrived.conversation) {
        try {
          const response = await getFaxListQuiet(faxListBody(arrived.conversation, 'received'));
          faxId = newestFaxIdOf(response?.data?.data?.result?.rows);
        } catch {
          faxId = '';
        }
      }
      const text = faxAnnouncer.report({ source: 'refresh', from: arrived.from, faxId }, Date.now());
      if (text) handleAlert({ type: 'info', text });
    };
    void announce();
  }, [conversations, faxLine, hasAnswer, unreadTotal]);

  return unreadTotal;
};
