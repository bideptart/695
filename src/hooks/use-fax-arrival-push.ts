import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { handleAlert } from '@/lib/utils';
import {
  FAX_RECEIVED_EVENT,
  createFaxAnnouncer,
  faxNoticesIn,
  noticeForPush,
  readFaxPush,
} from '@/lib/fax-arrival';

/* The server tells the person a fax line belongs to the moment a fax is
 * received (docs/FAX-ROUND-3.md, B). It comes the way the "number purchase
 * failed" notice comes: default-api hands a notification of type
 * `fax_received` to the notification service, the socket service stores it for
 * the bell and emits two events to that person's open tabs -
 *
 *   `fax_received`          { type, did_number, from, fax_id, pages }, where
 *                           `from` and `pages` may be null;
 *   `notification-unread`   the bell's counts, after which the app reads the
 *                           notification list again (socket-events-context).
 *
 * On the first, the fax conversations are asked for again at once, so the Fax
 * tab's count and the open conversation are right without waiting for the
 * 30-second refresh - which stays, for a tab whose socket is down.
 *
 * "New fax from <number>" is said once per fax whichever route it is seen by.
 * All three routes report to the one announcer below (lib/fax-arrival.ts has
 * the rule and its tests): this hook for the event and for the notification
 * list, and the Inbox's unread watch for the conversation list.
 */

/** One per page: the Inbox's refresh and the push must share what was said. */
export const faxAnnouncer = createFaxAnnouncer();

/* How long after an event that named no sender the notification list is
   looked at for one. The list is read again within a second or two of the
   event; past this, whatever turns up is not that fax. */
const BELL_WAIT_MS = 30_000;

/** Mounted once, in the signed-in layout. */
export const useFaxArrivalPush = () => {
  const { socketEventsManager, notificationArr } = useSocketEvents();
  const queryClient = useQueryClient();

  /* The fax notifications already in the bell, so the one an event is about
     can be told from those that were waiting. Null until the list is read. */
  const knownNoticesRef = useRef<Set<string> | null>(null);
  /* Set when an event arrives that does not say who the fax is from. */
  const awaitingSenderRef = useRef<{ since: number; known: Set<string> | null } | null>(null);

  useEffect(() => {
    if (!socketEventsManager) return;

    const onFaxReceived = (payload: unknown) => {
      const push = readFaxPush(payload);
      if (!push) return;

      /* Every reader of the conversation list - the Fax tab's total and the
         list itself - shares this key. Only what is on screen is asked for.
         The conversation that is open is read again too, so a fax that has
         arrived in it is there at once. */
      queryClient.invalidateQueries({ queryKey: ['faxToNumberList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['faxList'], exact: false });

      /* An event with nothing in it at all - no sender and no fax id. The
         server does not send one like this; if one ever arrives, who it is
         from is in its notification, which is read below. */
      if (!push.from && !push.faxId) {
        awaitingSenderRef.current = { since: Date.now(), known: knownNoticesRef.current };
        return;
      }
      /* `from` is null for a fax whose sender the carrier did not give; it is
         announced all the same, without a number. */
      const text = faxAnnouncer.report({ source: 'push', from: push.from, faxId: push.faxId }, Date.now());
      if (text) handleAlert({ type: 'info', text });
    };

    socketEventsManager.on(FAX_RECEIVED_EVENT, onFaxReceived);
    return () => {
      socketEventsManager.off(FAX_RECEIVED_EVENT, onFaxReceived);
    };
  }, [socketEventsManager, queryClient]);

  /* The sender of a fax whose event carried nothing is in its notification. */
  useEffect(() => {
    const notices = faxNoticesIn(notificationArr);
    const awaiting = awaitingSenderRef.current;
    const now = Date.now();

    if (awaiting && now - awaiting.since <= BELL_WAIT_MS) {
      const notice = noticeForPush(notices, awaiting.known, now);
      if (notice) {
        awaitingSenderRef.current = null;
        const text = faxAnnouncer.report({ source: 'bell', from: notice.from, noticeId: notice.id }, now);
        if (text) handleAlert({ type: 'info', text });
      }
    } else if (awaiting) {
      awaitingSenderRef.current = null;
    }

    /* An empty list is also what the page holds before the bell has been read
       at all, so it is not taken as "there are none". */
    if (Array.isArray(notificationArr) && notificationArr.length) {
      knownNoticesRef.current = new Set(notices.map((notice) => notice.id));
    }
  }, [notificationArr]);
};
