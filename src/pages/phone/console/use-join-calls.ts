import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { buildConferenceMergePayload } from '@/components/dialpad/utils/merge-payload';
import { isTerminalSession } from './use-console-call';

/**
 * Adding a call, and joining calls into one, surviving the stage re-rendering.
 * (21 Sep, owner: Add dials and waits; Merge is a separate press.)
 *
 * Built 21 September 2026, the same day as add-participant.tsx, because the
 * version inside that component could never finish. The owner's report: after
 * dialling the second person the keypad was still on screen, nothing merged,
 * and merging by hand took three presses.
 *
 * WHY IT COULD NEVER FINISH. "Place the call, wait for the answer, then merge"
 * was state inside AddParticipant. But the moment the second call starts
 * ringing the stage returns its `dialing` screen, which does not render
 * AddParticipant - so the component unmounted and the pending add was thrown
 * away. When the person answered, the stage came back to `active` with the Add
 * panel still marked open, and a brand-new AddParticipant mounted: blank, with
 * its keypad open, and no memory that it was meant to merge anything. That is
 * the keypad the owner still saw, and why the join never happened on its own.
 *
 * So the job lives here, in a hook StageColumn calls above its early returns,
 * and the panel is closed the moment the call is placed.
 *
 * It also fixes two smaller faults in the original:
 *
 *   - The new call was found by comparing the typed number with the session's
 *     remote number. Type 78678 69278, get +917867869278 back, and it never
 *     matched. The new call is now "the session that did not exist when Add
 *     was pressed", with the number comparison only as a fallback.
 *   - The retry was a single timeout inside an effect, so it only retried when
 *     some dependency happened to change. It is an interval now.
 */

const POLL_MS = 700;
/* About ten seconds for the switch to report both leg ids after the answer. */
const MAX_TRIES = 14;
/* How long a placed call has to show up as a session at all. */
const APPEAR_MS = 8000;
/* How long to keep saying "joining" after the merge was sent, waiting for the
   conference to be reported back. */
const SETTLE_MS = 12000;

type Job = {
  kind: 'add' | 'merge';
  name: string;
  /* add: the number dialled. merge: the id of the call being brought in. */
  target: string;
  knownIds: string[];
  phase: 'calling' | 'joining' | 'sent';
  startedAt: number;
};

const normalize = (v?: string | null) => String(v || '').replace(/\s+/g, '').trim();
const tail = (v?: string | null) => normalize(v).replace(/\D/g, '').slice(-10);

const liveOf = (sessions: Record<string, DialpadSession> | undefined) =>
  Object.values(sessions || {}).filter((s) => !isTerminalSession(s)) as DialpadSession[];

export const useJoinCalls = ({
  session,
  dialpad,
  socketEventsManager,
  conferenceOwner,
}: {
  session: DialpadSession | null;
  dialpad: any;
  socketEventsManager: any;
  conferenceOwner: string;
}) => {
  const [job, setJob] = useState<Job | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const triesRef = useRef(0);
  const seenTargetRef = useRef(false);

  /* The interval reads the latest values through refs, so it is created once
     per job phase and not torn down on every session update. */
  const sessionsRef = useRef(dialpad.sessions);
  sessionsRef.current = dialpad.sessions;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const finish = useCallback((message: string | null) => {
    setJob(null);
    setFailed(message);
    triesRef.current = 0;
    seenTargetRef.current = false;
  }, []);

  useEffect(() => {
    if (!job || !socketEventsManager) return;

    const tick = () => {
      const live = liveOf(sessionsRef.current);

      /* Sent, and waiting for the switch to say the conference exists. */
      if (job.phase === 'sent') {
        const joined = live.some((s) => s.conferenceData) || live.length < 2;
        if (joined) return finish(null);
        if (Date.now() - job.startedAt > SETTLE_MS) {
          finish(
            'The merge was sent but the switch has not confirmed it. If they still cannot hear each other, press Merge into one call again.',
          );
        }
        return;
      }

      const target =
        job.kind === 'merge'
          ? live.find((s) => s.id === job.target)
          : live.find((s) => !job.knownIds.includes(s.id)) ||
            live.find(
              (s) =>
                normalize(s.remoteNumber) === job.target ||
                normalize(s.extension) === job.target ||
                (tail(job.target).length >= 7 && tail(s.remoteNumber) === tail(job.target)),
            );

      if (!target) {
        if (seenTargetRef.current || Date.now() - job.startedAt > APPEAR_MS) {
          finish(`${job.name} did not join. Nothing on your call changed.`);
        }
        return;
      }
      seenTargetRef.current = true;
      if (!target.hasAnswered) return;

      // Added, not merged: the agent speaks to them first and presses Merge when ready.
      if (job.kind === 'add') {
        toast.success(`${job.name} answered. Press Merge into one call when you are ready.`);
        return finish(null);
      }

      const anchor =
        live.find((s) => s.id !== target.id && s.id === sessionRef.current?.id) ||
        live.find((s) => s.id !== target.id) ||
        null;
      if (!anchor) return finish(`${job.name} answered, but your other call has ended.`);

      triesRef.current += 1;
      const { payload } = buildConferenceMergePayload({
        anchorSession: anchor,
        currentSession: anchor,
        targetSession: target,
        conferenceId: String(anchor.conferenceData?.conference_id || '').trim(),
        conferenceOwner,
      });

      if (payload) {
        dialpad.expectConference?.([anchor.id, target.id]);
        socketEventsManager.emit('add-call-conf', { data: payload });
        toast.success('Joining your calls.');
        triesRef.current = 0;
        setJob({ ...job, phase: 'sent', startedAt: Date.now() });
        return;
      }

      if (triesRef.current >= MAX_TRIES) {
        /* Deliberately hangs nothing up. Both calls are live and the stage
           still offers the merge by hand. */
        finish(
          'The switch has not reported both call ids, so the calls could not be joined. Both calls are still up — press Merge into one call to try again.',
        );
      }
    };

    const id = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(id);
  }, [job, socketEventsManager, conferenceOwner, finish, dialpad]);

  /* Dial somebody and join them when they answer. */
  const startAdd = useCallback(
    (target: string, name: string) => {
      const t = normalize(target);
      if (!t) return;
      triesRef.current = 0;
      seenTargetRef.current = false;
      setFailed(null);
      setJob({
        kind: 'add',
        name,
        target: t,
        knownIds: liveOf(sessionsRef.current).map((s) => s.id),
        phase: 'calling',
        startedAt: Date.now(),
      });
      dialpad.handleTransfer('speak_first', t);
    },
    [dialpad],
  );

  /* Join a call that is already up. One press: no list, no second button. */
  const startMerge = useCallback((target: DialpadSession, name: string) => {
    triesRef.current = 0;
    seenTargetRef.current = true;
    setFailed(null);
    setJob({
      kind: 'merge',
      name,
      target: target.id,
      knownIds: [],
      phase: 'joining',
      startedAt: Date.now(),
    });
  }, []);

  /* Stop an add that is still ringing. Only ever ends the NEW call. */
  const cancel = useCallback(() => {
    if (job?.kind === 'add' && job.phase === 'calling') {
      const target = liveOf(sessionsRef.current).find((s) => !job.knownIds.includes(s.id));
      if (target && !target.hasAnswered) dialpad.endCall(target.id);
    }
    finish(null);
  }, [job, dialpad, finish]);

  return { job, failed, clearFailed: () => setFailed(null), startAdd, startMerge, cancel };
};
