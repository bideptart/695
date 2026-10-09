import { useEffect, useMemo, useState } from 'react';
import { useUser } from '@/hooks/use-user';
import { useMyPresence } from '@/hooks/use-my-presence';
import { dndReason, myDndState, type MyDndState } from '@/lib/my-dnd-state';

/* How often a schedule is re-judged. A schedule starts and ends on the minute,
   so the dot is at most this late; only ticks while a schedule is switched on. */
const SCHEDULE_TICK_MS = 30_000;

const scheduleIsOn = (callForwarding: unknown): boolean => {
  try {
    const record =
      typeof callForwarding === 'string' ? JSON.parse(callForwarding) : callForwarding;
    return record?.dnd_schedule?.enabled === true;
  } catch {
    return false;
  }
};

/**
 * Whether Do Not Disturb is holding back your calls right now, and why: your
 * status, the My Phone switch, or the schedule (src/lib/my-dnd-state.ts).
 *
 * Read from the signed-in user record (`['getUsersDetails']`), which My Phone
 * refreshes after every save, so turning the switch on shows on the avatar at
 * once. Only your own: colleagues still see the status you broadcast.
 */
export const useMyDnd = (): MyDndState & { reason: string | null } => {
  const { user } = useUser();
  const { status } = useMyPresence();
  const callForwarding = user?.call_forwarding;
  const settings = user?.settings;
  const ticking = scheduleIsOn(callForwarding);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), SCHEDULE_TICK_MS);
    return () => window.clearInterval(id);
  }, [ticking]);

  return useMemo(() => {
    const state = myDndState({ callForwarding, settings, presence: status, now: new Date(now) });
    return { ...state, reason: dndReason(state) };
  }, [callForwarding, settings, status, now]);
};

export default useMyDnd;
