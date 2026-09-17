import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useDialpad } from '@/hooks/use-dialpad';
import type { DialpadSession } from '@/context/dialpad-context';
import { INCOMING_UNANSWERED_EVENT } from '@/lib/agent-duty';
import { isTerminalSession } from './use-console-call';

/**
 * Refreshes the call list when a call ends.
 *
 * The list is an infinite query keyed on `console-call-list`, and nothing was
 * telling it a call had happened. It refetched on mount, on window refocus, or
 * when someone pressed the refresh button — so a call placed from this very
 * page did not appear afterwards, and looked like the log was simply slow.
 *
 * The WebRTC session ends before the switch has finished writing its CDR. The
 * hook therefore returns a short-lived terminal-session snapshot for an
 * immediate optimistic row, while refetches reconcile it with the CDR.
 */

/* First attempt is quick because most CDRs land almost immediately; the later
   ones cover a slow write without making the common case wait for them. */
const RETRY_DELAYS_MS = [0, 250, 700, 1400, 2500, 4000, 8000];
const OPTIMISTIC_LIFETIME_MS = 15_000;

export const useCallLogRefresh = () => {
  const queryClient = useQueryClient();
  const { sessions } = useDialpad();
  const [pendingCalls, setPendingCalls] = useState<DialpadSession[]>([]);

  /* Which sessions have already triggered a refresh, so a session sitting in
     'ended' across re-renders does not schedule the timers again. */
  const handledRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<number[]>([]);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;

  const retainPendingCall = (session: DialpadSession) => {
    const id = String(session.id || '');
    if (!id) return;
    setPendingCalls((current) => [
      ...current.filter((pending) => pending.id !== id),
      { ...session },
    ]);
    const expiryTimer = window.setTimeout(() => {
      setPendingCalls((current) => current.filter((pending) => pending.id !== id));
    }, OPTIMISTIC_LIFETIME_MS);
    timersRef.current.push(expiryTimer);
  };

  useEffect(() => {
    const all = Object.values(sessions || {});

    /* Forget sessions the dialpad has dropped, so the set cannot grow for the
       lifetime of the tab. */
    const liveIds = new Set(all.map((session: any) => String(session?.id || '')));
    handledRef.current.forEach((id) => {
      if (!liveIds.has(id)) handledRef.current.delete(id);
    });

    all.forEach((session: any) => {
      const id = String(session?.id || '');
      if (!id || handledRef.current.has(id)) return;
      if (!isTerminalSession(session)) return;

      handledRef.current.add(id);
      /* Paint the completed/cancelled call before the CDR pipeline finishes.
         The list de-duplicates this snapshot against the real row, and this
         timeout is only a safety net if the server event never arrives. */
      retainPendingCall(session as DialpadSession);

      RETRY_DELAYS_MS.forEach((delay) => {
        const timer = window.setTimeout(() => {
          /* Predicate rather than an exact key: the list is keyed by source,
             direction and date range, so the tab the person is looking at is
             only one of several cached variants. Refreshing the lot means the
             call is there whichever filter they switch to next. */
          queryClient.invalidateQueries({
            predicate: (query) => query.queryKey?.[0] === 'console-call-list',
          });
        }, delay);
        timersRef.current.push(timer);
      });
    });
  }, [sessions, queryClient]);

  useEffect(() => {
    const onIncomingUnanswered = (event: Event) => {
      const sessionId = String((event as CustomEvent)?.detail?.sessionId || '');
      const session = sessionsRef.current?.[sessionId] as DialpadSession | undefined;
      if (!session) return;
      handledRef.current.add(sessionId);
      retainPendingCall({
        ...session,
        status: 'ended',
        endedAt: Date.now(),
        cause: 'Cancelled',
        eventOriginator: 'remote',
      });
      RETRY_DELAYS_MS.forEach((delay) => {
        const timer = window.setTimeout(() => {
          queryClient.invalidateQueries({
            predicate: (query) => query.queryKey?.[0] === 'console-call-list',
          });
        }, delay);
        timersRef.current.push(timer);
      });
    };
    window.addEventListener(INCOMING_UNANSWERED_EVENT, onIncomingUnanswered);
    return () => window.removeEventListener(INCOMING_UNANSWERED_EVENT, onIncomingUnanswered);
  }, [queryClient]);

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current = [];
    },
    [],
  );

  return pendingCalls;
};

export default useCallLogRefresh;
