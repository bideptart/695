import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { getSessionSipCallId } from '@/components/dialpad/utils/transcription-request';
import CallParkPanel from './call-park-panel';
import { PARK_POLL_MS, parkedRowsFrom, type ParkedCall } from './parked-calls-strip';
import { isTerminalSession, sessionSeconds } from './use-console-call';
import { useCallerName } from './use-caller-name';
import './console.css';
import './console-incall.css';
import './console-redesign.css';

/**
 * The console's Call Park panel, lent to the campaign call screen's dock
 * (12 Oct 2026), the same way add-participant-embed.tsx lends Add.
 *
 * It parks exactly as the /phone stage does (stage-column.tsx `parkCall`):
 * the same guards, the same fire-and-forget `park-call` request, and the same
 * proof - a new row in the company's park lot (`park-lots`) for this call
 * within 12 seconds, in the slot the agent chose or, when the switch chose,
 * carrying the caller's number or appearing once this call's leg has gone.
 *
 * One thing differs, and it is why the wait lives in this module rather than
 * in React state. On /phone the stage outlives the call. Here a park that
 * works ends the agent's leg, the call screen gives way to the wrap-up and
 * this panel is unmounted with it - so the wait, and the toast that reports
 * it, carry on without the panel.
 *
 * Console styles stay scoped under `.mcm-console` (see add-participant-embed),
 * and this module is loaded only when Park is first pressed.
 */

const PARK_CONFIRM_MS = 12000;
/* The /phone stage hears the lot through the Parked calls bar every 5 s.
   Nothing else polls it here, so the wait asks a little more often. */
const PARK_CONFIRM_POLL_MS = 1500;

const parkNumberKey = (value: unknown) => String(value || '').replace(/\D/g, '');

type PendingPark = {
  sessionId: string;
  caller: string;
  remoteNumberKey: string;
  /** the slot the agent chose; '' when the switch was left to choose */
  slot: string;
  baselineRows: string[];
  expiresAt: number;
};

let pendingPark: PendingPark | null = null;
const listeners = new Set<() => void>();
const setPendingPark = (next: PendingPark | null) => {
  pendingPark = next;
  listeners.forEach((listener) => listener());
};
const subscribePendingPark = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getPendingPark = () => pendingPark;

const waitForParkedRow = ({
  socketEventsManager,
  pending,
  isSessionGone,
  onUnconfirmed,
}: {
  socketEventsManager: any;
  pending: PendingPark;
  isSessionGone: () => boolean;
  onUnconfirmed: (message: string) => void;
}) => {
  const baseline = new Set(pending.baselineRows);
  let finished = false;
  let pollTimer = 0;
  let expiryTimer = 0;
  const finish = () => {
    finished = true;
    window.clearInterval(pollTimer);
    window.clearTimeout(expiryTimer);
    setPendingPark(null);
  };
  const check = (rows: ParkedCall[]) => {
    if (finished) return;
    const confirmedRow = rows.find((row) => {
      const rowKey = row.uuid || `slot:${row.slot}`;
      if (baseline.has(rowKey)) return false;
      if (pending.slot) return String(row.slot) === pending.slot;
      return (
        (Boolean(pending.remoteNumberKey) &&
          parkNumberKey(row.caller_number) === pending.remoteNumberKey) ||
        isSessionGone()
      );
    });
    if (!confirmedRow) return;
    finish();
    toast.success(
      `${pending.caller} is parked on *${confirmedRow.slot} — dial *${confirmedRow.slot} or use Pick up a parked call to take them back.`,
    );
  };
  const ask = () => {
    if (finished) return;
    try {
      socketEventsManager.emit('park-lots', { data: {} }, (resp: any) => check(parkedRowsFrom(resp)));
    } catch {
      /* the hub is away; the expiry below reports it */
    }
  };
  pollTimer = window.setInterval(ask, PARK_CONFIRM_POLL_MS);
  expiryTimer = window.setTimeout(
    () => {
      if (finished) return;
      finish();
      const message = 'The call service did not confirm Park. Check the call and try again.';
      toast.error(message);
      onUnconfirmed(message);
    },
    Math.max(0, pending.expiresAt - Date.now()),
  );
};

const CallParkEmbed = ({
  session,
  onClose,
  className,
}: {
  session: DialpadSession | null;
  onClose: () => void;
  /** Lets the host place the panel (the campaign call screen does). */
  className?: string;
}) => {
  const { sessions, getSessionPeerConnection } = useDialpad();
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const { callerName } = useCallerName();
  const [rows, setRows] = useState<ParkedCall[]>([]);
  const [rowsReady, setRowsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const pending = useSyncExternalStore(subscribePendingPark, getPendingPark);
  const mountedRef = useRef(true);
  /* What this panel last saw of the calls. Kept after it unmounts, so the
     wait can still tell that the parked leg ended (the last render it gets
     is the one where the call reads 'ended'). */
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /* The lot, asked for the same way the Parked calls bar asks for it. */
  useEffect(() => {
    if (!socketEventsManager || typeof socketEventsManager.emit !== 'function') return;
    let alive = true;
    const ask = () => {
      try {
        socketEventsManager.emit('park-lots', { data: {} }, (resp: any) => {
          if (!alive) return;
          setRows(parkedRowsFrom(resp));
          setRowsReady(true);
        });
      } catch {
        /* the hub is away; keep whatever we last knew */
      }
    };
    ask();
    const timer = window.setInterval(ask, PARK_POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [socketEventsManager]);

  /* The call card's clock. */
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const liveSessions = Object.values(sessions || {}).filter((s) => !isTerminalSession(s));
  const myExtension = String(
    user?.user_info?.extension || (user as any)?.sip_credentials?.extension || '',
  ).trim();

  /* `slot` is the one the agent chose, or '' to let the switch take the
     first free one. Failures show in the panel, where the agent is looking,
     as well as in a toast; the call is never touched. */
  const parkCall = (slot = '') => {
    if (!session || getPendingPark()) return;
    const fail = (message: string) => {
      setError(message);
      toast.error(message);
    };
    if (session.conferenceData) {
      fail('A conference cannot be parked. Park a caller before merging, or hang up the others first.');
      return;
    }
    if (liveSessions.length !== 1) {
      fail('Park works on one call at a time. End or merge the other call first.');
      return;
    }
    if (!rowsReady) {
      fail('Parked calls are still loading. Try Park again in a moment.');
      return;
    }
    if (!socketEventsManager?.connected) {
      fail('The call service is unavailable. Try Park again when it reconnects.');
      return;
    }
    const sipCallId = getSessionSipCallId(session);
    if (!sipCallId) {
      fail('This call is missing its call ID, so it cannot be parked safely.');
      return;
    }
    if (slot && rows.some((row) => String(row.slot) === slot)) {
      fail(`*${slot} already holds a call. Choose a free slot.`);
      return;
    }
    try {
      setError(null);
      socketEventsManager.emit('park-call', {
        data: {
          type: 'park-call',
          sipCallId,
          conferenceOwner: String(user?.user_info?.extension || '').trim(),
          ...(slot ? { slot } : {}),
        },
      });
      const sessionId = session.id;
      /* Whether this leg had media when it was parked; once the call has
         ended the dialer drops it, which is how the wait knows after this
         panel has gone. */
      const hadPeerConnection = Boolean(getSessionPeerConnection?.(sessionId));
      const next: PendingPark = {
        sessionId,
        caller: callerName(session),
        remoteNumberKey: parkNumberKey(session.remoteNumber),
        slot,
        baselineRows: rows.map((row) => row.uuid || `slot:${row.slot}`),
        expiresAt: Date.now() + PARK_CONFIRM_MS,
      };
      setPendingPark(next);
      waitForParkedRow({
        socketEventsManager,
        pending: next,
        isSessionGone: () => {
          const seen = sessionsRef.current?.[sessionId];
          if (!seen || isTerminalSession(seen)) return true;
          return hadPeerConnection && !getSessionPeerConnection?.(sessionId);
        },
        onUnconfirmed: (message) => {
          if (mountedRef.current) setError(message);
        },
      });
    } catch {
      fail('Could not reach the call service. The call remains connected.');
    }
  };

  if (!session) return null;

  return (
    <div className={`mcm-console mcm-console-embed${className ? ` ${className}` : ''}`}>
      <CallParkPanel
        callerLabel={callerName(session)}
        callerNumber={String(session.remoteNumber || '')}
        callSeconds={sessionSeconds(session)}
        extension={myExtension}
        direction={session.direction === 'incoming' ? 'Inbound' : 'Outbound'}
        parkedRows={rows}
        rowsReady={rowsReady}
        pending={Boolean(pending)}
        error={error}
        onCancel={onClose}
        onPark={parkCall}
      />
    </div>
  );
};

export default CallParkEmbed;
