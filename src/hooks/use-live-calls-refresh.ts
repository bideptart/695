import { useEffect } from 'react';
import { useSocketEvents } from '@/hooks/use-socket-events';

/* The monitoring screens ask the server for the live calls every 5 s. */
export const LIVE_CALLS_REFRESH_MS = 5000;

/* Screens that show live calls alongside other things (Performance, Coaching,
   the live dashboard) ask less often: each ask is several server round trips
   and a `show channels` on the switch, and these screens are open far longer. */
export const LIVE_CALLS_BACKGROUND_REFRESH_MS = 15000;

/* One timer for the whole tab, however many screens want it. Performance embeds
   the live dashboard, and both want live calls; two timers asked the server
   twice for the same answer. The fastest interval any mounted screen asked
   for wins, and the timer stops when the last one unmounts. */
const wanted = new Map<number, number>();
let nextId = 1;
let timer: number | undefined;
let timerMs = 0;
let latestRefresh: (() => boolean) | null = null;

const ask = () => {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  latestRefresh?.();
};

const reschedule = () => {
  const fastest = wanted.size ? Math.min(...wanted.values()) : 0;
  if (fastest === timerMs) return;
  if (timer !== undefined) window.clearInterval(timer);
  timer = undefined;
  timerMs = fastest;
  if (fastest > 0) timer = window.setInterval(ask, fastest);
};

const onVisible = () => {
  if (document.visibilityState === 'visible' && wanted.size) latestRefresh?.();
};

/**
 * Keep the live-call board fresh while the calling screen is mounted.
 *
 * The events refine rows between asks; the ask is what makes a screen opened
 * mid-call show that call, and what takes a call off when its hang-up event was
 * missed. Nothing is asked while the tab is hidden.
 */
export const useLiveCallsRefresh = (intervalMs: number = LIVE_CALLS_REFRESH_MS) => {
  const { refreshLiveCalls } = useSocketEvents();

  useEffect(() => {
    if (typeof refreshLiveCalls !== 'function') return undefined;
    latestRefresh = refreshLiveCalls;
    const id = nextId++;
    if (!wanted.size) document.addEventListener('visibilitychange', onVisible);
    wanted.set(id, Math.max(1000, intervalMs));
    reschedule();
    refreshLiveCalls();
    return () => {
      wanted.delete(id);
      if (!wanted.size) document.removeEventListener('visibilitychange', onVisible);
      reschedule();
    };
  }, [refreshLiveCalls, intervalMs]);
};
