import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import type { DialpadSession } from '@/context/dialpad-context';
import { maySkipWrapup } from '@/lib/wrapup-rule';
import { makeCallQueueAvailable } from '@/services/api';
import {
  selectWrapupSessionIds,
  wrapupSettleDelay,
} from '@/lib/console-wrapup-sessions';

/**
 * The five call states the console renders, straight from the artifact's
 * state machine (`S.call`). Unlike the artifact these are *derived* from the
 * real jssip sessions held in DialpadContext — nothing here simulates a call.
 */
export type ConsoleCallState = 'idle' | 'incoming' | 'dialing' | 'active' | 'wrapup';

const TERMINAL = new Set(['ended', 'failed']);
const RINGING = new Set(['incoming', 'ringing', 'calling', 'connecting', 'progress']);

export const isTerminalSession = (s?: DialpadSession | null) =>
  !!s && TERMINAL.has(String(s.status || '').toLowerCase());

const isLive = (s?: DialpadSession | null) => !!s && !isTerminalSession(s);

export const sessionSeconds = (s?: DialpadSession | null, now = Date.now()) => {
  if (!s) return 0;
  const from = s.connectedAt || s.startedAt;
  if (!from) return 0;
  const to = s.endedAt || now;
  return Math.max(0, Math.floor((to - from) / 1000));
};

export const mmss = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

export const useConsoleCall = () => {
  const dialpad = useDialpad();
  const { sessions, activeSessionId } = dialpad;

  // Keep the connected caller visible while a second leg is still ringing.
  // The dialpad marks the new outgoing leg active before it answers, but the
  // agent still needs the live controls and both call cards during that time.
  const liveSession = useMemo(() => {
    const all = Object.values(sessions || {});
    const explicit = activeSessionId ? sessions?.[activeSessionId] : null;
    if (explicit && isLive(explicit) && explicit.hasAnswered) return explicit;
    const answered = all.find((s) => isLive(s) && s.hasAnswered);
    if (answered) return answered;
    if (isLive(explicit)) return explicit as DialpadSession;
    return all.find(isLive) || null;
  }, [sessions, activeSessionId]);

  /**
   * Wrap-up is a console concept, not a SIP one: once a *connected* call ends
   * we hold the agent on the wrap-up screen until they save (or skip), which
   * is when the underlying session is finally cleared.
   */
  const [wrapupIds, setWrapupIds] = useState<string[]>([]);
  const queuedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const allSessions = Object.values(sessions || {});
    const eligibleIds = selectWrapupSessionIds(allSessions);
    const eligibleSet = new Set(eligibleIds);

    // Always withdraw a provisional item when later conference information
    // proves that its conversation is still running.
    setWrapupIds((current) => {
      const retained = current.filter((id) => eligibleSet.has(id));
      return retained.length === current.length ? current : retained;
    });

    const delay = wrapupSettleDelay(allSessions);
    if (delay === null) return;

    // Merge, consult transfer and conference events reach the browser in
    // separate socket messages. Wait briefly after the final-looking BYE so a
    // replacement live leg can arrive. The cleanup cancels this timer whenever
    // any session changes, so Wrap-up cannot win a race with the live call.
    const timer = window.setTimeout(() => {
      const fresh = eligibleIds.filter((id) => !queuedRef.current.has(id));
      if (!fresh.length) return;
      fresh.forEach((id) => queuedRef.current.add(id));
      setWrapupIds((current) => [
        ...current,
        ...fresh.filter((id) => !current.includes(id)),
      ]);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [sessions]);

  /**
   * Resolve who is on the call.
   *
   * `ensureSessionContactInfo` is not self-invoking — the context exposes it and
   * the only other caller lives inside the Dialpad component, which renders
   * nothing on /phone. Without this the console would only ever know the raw
   * number: no contact name, empty screen-pop, no contact on the brief and no
   * contactId for notes. It caches per number (including misses), so calling it
   * once per session is cheap.
   */
  const ensuredRef = useRef<Record<string, boolean>>({});
  const { ensureSessionContactInfo, getMatchedLiveCallBySession } = dialpad;
  useEffect(() => {
    Object.values(sessions || {}).forEach((s) => {
      if (!s || isTerminalSession(s) || ensuredRef.current[s.id]) return;
      ensuredRef.current[s.id] = true;
      void ensureSessionContactInfo(s);
    });
  }, [sessions, ensureSessionContactInfo]);

  /**
   * Match the SIP session to the platform's live-call record, which is what
   * fills `liveCallData` — sip_call_id, the DID, campaign and contact uuids.
   * Notes, dispositions and the transcript all key off those, and like the
   * contact lookup its only other caller lives inside the Dialpad component.
   */
  const { liveCalls = [] } = useSocketEvents();
  useEffect(() => {
    Object.values(sessions || {}).forEach((s) => {
      if (!s || isTerminalSession(s)) return;
      getMatchedLiveCallBySession(liveCalls, s);
    });
  }, [liveCalls, sessions, getMatchedLiveCallBySession]);

  const wrapupId = wrapupIds[0] || null;
  const wrapupSession = wrapupId ? sessions?.[wrapupId] || null : null;

  /* CC-11, 19 Sep 2026. This used to clear the browser's own session and tell
     nobody, so the picker on the switch kept the agent in wrap-up until the
     queue's timer expired regardless. The button hid a panel and changed
     nothing — which is exactly why the queue rule "Optional — the agent may
     skip it" behaved like the plain timer.

     It now also puts the agent back in the queue, but ONLY where the rule
     genuinely permits skipping. `maySkipWrapup` is true for OPTIONAL alone, and
     answers false for an unreadable rule: putting somebody back is an action
     taken ON an agent, and delivering a caller to a person still writing their
     last note is worse than leaving a button as inert as it has always been.

     The panel closes either way. A failed call to the server must not trap the
     agent in a wrap-up they were entitled to leave, so the local clear happens
     first and the notification is best-effort. */
  const endWrapup = useCallback(() => {
    const ending = wrapupId ? sessions?.[wrapupId] || null : null;
    const queueUuid = String((ending as any)?.queueMetaData?.id || '').trim();
    const rule = (ending as any)?.queueMetaData?.response?.settings?.after_call?.wrapup_prompt;

    if (wrapupId) dialpad.clearSession(wrapupId);
    setWrapupIds((current) => current.filter((id) => id !== wrapupId));

    if (queueUuid && maySkipWrapup(rule)) {
      Promise.resolve(
        makeCallQueueAvailable({ queue_uuid: queueUuid, status: 'Available', state: 'Waiting' }),
      ).catch(() => {
        /* Swallowed on purpose. The agent has already left the panel; the
           queue's own wrap-up timer remains the backstop, which is the same
           behaviour they had before this existed. */
      });
    }
  }, [dialpad, wrapupId, sessions]);

  /* The settle delay above leaves a gap: the call has ended, so there is no
     live session, but Wrap-up has not been queued yet. With nothing to show,
     the console fell back to `idle` and the agent saw the dial pad for a
     second between the call and its wrap-up. Hold the call that just ended on
     screen for that gap instead; a replacement leg from a merge or transfer
     still takes over the moment it arrives, because `liveSession` wins. */
  const settlingSession = useMemo(() => {
    if (liveSession || wrapupSession) return null;
    const allSessions = Object.values(sessions || {});
    if (wrapupSettleDelay(allSessions) === null) return null;
    const pendingIds = selectWrapupSessionIds(allSessions).filter(
      (id) => !queuedRef.current.has(id),
    );
    const pendingId = pendingIds[pendingIds.length - 1];
    return pendingId ? sessions?.[pendingId] || null : null;
  }, [liveSession, wrapupSession, sessions]);

  const session = liveSession || wrapupSession || settlingSession;

  const state: ConsoleCallState = useMemo(() => {
    if (liveSession) {
      const status = String(liveSession.status || '').toLowerCase();
      if (liveSession.hasAnswered || status === 'confirmed' || status === 'accepted') {
        return 'active';
      }
      if (liveSession.direction === 'incoming') return 'incoming';
      if (RINGING.has(status) || liveSession.direction === 'outgoing') return 'dialing';
      return 'active';
    }
    if (wrapupSession) return 'wrapup';
    if (settlingSession) return 'active';
    return 'idle';
  }, [liveSession, wrapupSession, settlingSession]);

  // Ticking clock for the on-screen timer. Only runs while a call is up.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state === 'idle') return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [state]);

  const secs = sessionSeconds(session, now);

  return {
    dialpad,
    session,
    state,
    secs,
    wrapupSession,
    wrapupRemaining: wrapupIds.length,
    endWrapup,
    isRegistered: dialpad.isRegistered,
    uaStatus: dialpad.uaStatus,
  };
};
