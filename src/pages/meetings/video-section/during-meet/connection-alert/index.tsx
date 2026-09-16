import { useJitsi } from '@/hooks/use-jitsi';
import { LucideWifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/* lib-jitsi-meet reconnects on its own, so the useful thing to show is not an
   error but the fact that it is trying. The "back" state is held briefly and
   then cleared, so a short blip does not leave a banner sitting on screen. */
const RESTORED_VISIBLE_MS = 2500;

const ConnectionAlert = () => {
  const { isConnectionInterrupted, isRoomJoined } = useJitsi();
  const [showRestored, setShowRestored] = useState(false);
  const wasInterrupted = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (!isConnectionInterrupted && wasInterrupted.current) {
      setShowRestored(true);
      timer = setTimeout(() => setShowRestored(false), RESTORED_VISIBLE_MS);
    }
    wasInterrupted.current = isConnectionInterrupted;

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [isConnectionInterrupted]);

  if (!isRoomJoined) return null;
  if (!isConnectionInterrupted && !showRestored) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 top-4 z-[60] -translate-x-1/2"
    >
      {isConnectionInterrupted ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/15 px-3.5 py-2 text-amber-200 shadow-lg backdrop-blur">
          <LucideWifiOff className="h-4 w-4 shrink-0 animate-pulse" />
          <div className="flex flex-col leading-tight">
            <span className="text-sm font-medium">Connection lost — reconnecting…</span>
            <span className="text-[11px] text-amber-200/70">
              Others cannot see or hear you until this clears.
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-2 text-emerald-200 shadow-lg backdrop-blur">
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
          <span className="text-sm font-medium">You are back in the meeting</span>
        </div>
      )}
    </div>
  );
};

export default ConnectionAlert;
