import { useEffect, useState } from 'react';
import type { DialpadSession } from '@/context/dialpad-context';
import { registerCallControlRollback } from '@/lib/call-control-refusal';
import { handleAlert } from '@/lib/utils';
import { buildConferenceMergePayload } from './merge-payload';

/**
 * "Add straight in" on the campaign call screen's Add sheet (12 Oct 2026).
 *
 * The agent picks a colleague and presses Add straight in: the colleague is
 * dialled as a second call and, the moment they answer, the two calls are
 * merged exactly as the Merge panel merges them (dialpad-merge-list.tsx
 * handleMerge: the same payload builder, the same 2-second settle, the same
 * refusal rollback). Nothing here invents a new way of merging.
 *
 * WHY THE JOB LIVES IN THIS MODULE AND NOT IN THE SHEET. The sheet closes the
 * moment the call is placed, and the call screen itself can be swapped out
 * while the second call rings. A pending merge held in component state was
 * thrown away by exactly that on /phone (see use-join-calls.ts). So the job and
 * its timers are module-level; the watcher hook only feeds it the latest
 * sessions and runs the checks while a call screen is mounted.
 *
 * It gives up, plainly, rather than guessing:
 *   - not answered in 45 seconds: the merge is dropped, the ringing call is
 *     left alone, and the agent is told to press Merge if they answer later;
 *   - the new call or the customer's call ends first: dropped, and said so;
 *   - answered, but the switch never reports both call ids: dropped after ten
 *     seconds, both calls stay up, Merge is one press away in the dock.
 *
 * In a conference the switch invites the person straight in (add-call-conf
 * with the conference id); the job then only watches the roster so the agent
 * hears whether they joined.
 */

export const AUTO_MERGE_ANSWER_MS = 45_000;
/* The Merge panel's settle before it emits (dialpad-merge-list.tsx). */
const MERGE_SETTLE_MS = 2_000;
/* After the answer, how long the switch has to report both call ids. */
const MERGE_IDS_MS = 10_000;
/* How long a placed call has to show up as a session at all. */
const APPEAR_MS = 8_000;
const POLL_MS = 500;
/* The browser-side ceiling the Merge panel enforces. */
const MAX_CONFERENCE_CONNECTED_MEMBERS = 5;

type MergeJob = {
  kind: 'merge';
  name: string;
  /* The number or extension dialled. */
  target: string;
  /* The customer's call - the one the colleague is merged into. */
  originalId: string;
  /* Every call that was up when Add was pressed; the new call is the one that
     was not (a typed 98200 11223 comes back as +919820011223). */
  knownIds: string[];
  newId: string | null;
  phase: 'calling' | 'answered' | 'settling';
  startedAt: number;
  answeredAt: number | null;
};

type ConferenceJob = {
  kind: 'conference';
  name: string;
  /* The participant key the roster will carry once they join. */
  targetKey: string;
  sessionId: string;
  startedAt: number;
};

export type AutoMergeJob = MergeJob | ConferenceJob;

type Latest = {
  sessions: Record<string, DialpadSession>;
  activeSessionId: string | null;
  socketEventsManager: any;
  conferenceOwner: string;
  expectConference?: (sessionIds: string[]) => void;
};

let job: AutoMergeJob | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let latest: Latest | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const clearTimers = () => {
  if (expiryTimer) clearTimeout(expiryTimer);
  if (settleTimer) clearTimeout(settleTimer);
  expiryTimer = null;
  settleTimer = null;
};

const finish = (message?: { text: string; type: 'info' | 'success' | 'warning' | 'error' }) => {
  clearTimers();
  job = null;
  notify();
  if (message) handleAlert(message);
};

const normalize = (value?: string | null) => String(value || '').replace(/\s+/g, '').trim();
const tail = (value?: string | null) => normalize(value).replace(/\D/g, '').slice(-10);
export const participantKey = (value?: string | null) => {
  const userPart = normalize(value).replace(/^sip:/i, '').split('@')[0];
  return /^\+?[0-9().-]+$/.test(userPart) ? userPart.replace(/\D/g, '') : userPart.toLowerCase();
};

const isTerminal = (leg?: DialpadSession | null) =>
  !leg || ['ended', 'failed'].includes(String(leg.status || '').toLowerCase());
/* The Merge panel's own two tests: connected for offering the merge, and
   accepted/confirmed again after the settle. */
const isConnected = (leg?: DialpadSession | null) =>
  Boolean(
    leg &&
      !isTerminal(leg) &&
      (leg.hasAnswered || ['accepted', 'confirmed'].includes(String(leg.status || '').toLowerCase())),
  );
const isReady = (leg?: DialpadSession | null) =>
  Boolean(leg && ['accepted', 'confirmed'].includes(String(leg.status || '').toLowerCase()));
const connectedMembers = (leg?: DialpadSession | null) =>
  (Array.isArray(leg?.conferenceData?.conference_members)
    ? leg!.conferenceData.conference_members
    : []
  ).filter((member: any) => !member?.left).length;

export const getAutoMergeJob = () => job;

/** Dial-and-join: call `start` AFTER makeCall returned true. */
export const startAutoMerge = (args: {
  name: string;
  target: string;
  originalId: string;
  knownIds: string[];
}) => {
  clearTimers();
  job = {
    kind: 'merge',
    name: args.name,
    target: normalize(args.target),
    originalId: args.originalId,
    knownIds: args.knownIds,
    newId: null,
    phase: 'calling',
    startedAt: Date.now(),
    answeredAt: null,
  };
  const started = job;
  expiryTimer = setTimeout(() => {
    if (job !== started || job.phase !== 'calling') return;
    finish({
      text: `${started.name} hasn’t answered after 45 seconds, so they won’t be joined automatically. If they answer, press Merge to bring them in.`,
      type: 'warning',
    });
  }, AUTO_MERGE_ANSWER_MS);
  notify();
};

/** A conference invite was sent; say whether the person joined. */
export const startConferenceInviteWatch = (args: {
  name: string;
  target: string;
  sessionId: string;
}) => {
  clearTimers();
  job = {
    kind: 'conference',
    name: args.name,
    targetKey: participantKey(args.target),
    sessionId: args.sessionId,
    startedAt: Date.now(),
  };
  const started = job;
  expiryTimer = setTimeout(() => {
    if (job !== started) return;
    finish({
      text: `The call service did not confirm ${started.name} joined. Check the call and try again.`,
      type: 'warning',
    });
  }, AUTO_MERGE_ANSWER_MS);
  notify();
};

export const cancelAutoMerge = () => {
  if (job) finish();
};

const mergeNow = (current: DialpadSession, target: DialpadSession, started: MergeJob) => {
  const ctx = latest;
  if (!ctx) return;
  const membersNow = Math.max(connectedMembers(current), connectedMembers(target));
  if (membersNow > MAX_CONFERENCE_CONNECTED_MEMBERS) {
    finish({ text: 'Maximum conference members limit reached', type: 'error' });
    return;
  }
  const { payload } = buildConferenceMergePayload({
    anchorSession: current,
    currentSession: current,
    targetSession: target,
    conferenceId: String(current.conferenceData?.conference_id || '').trim(),
    conferenceOwner: ctx.conferenceOwner,
  });
  if (!payload) {
    /* The switch reports call ids a moment after the answer: "not yet" is
       normal. Keep asking until MERGE_IDS_MS, then hand it to the agent. */
    if (Date.now() - (started.answeredAt || Date.now()) > MERGE_IDS_MS) {
      finish({
        text: `${started.name} answered, but the calls could not be joined automatically. Both calls are still up — press Merge to join them.`,
        type: 'warning',
      });
    }
    return;
  }
  if (!ctx.socketEventsManager) {
    finish({ text: 'The call service is unavailable. Both calls are still up — press Merge when it reconnects.', type: 'error' });
    return;
  }
  started.phase = 'settling';
  notify();
  settleTimer = setTimeout(() => {
    settleTimer = null;
    if (job !== started) return;
    const now = latest;
    const latestCurrent = now?.sessions?.[current.id];
    const latestTarget = now?.sessions?.[target.id];
    if (!now || !isReady(latestCurrent) || !isReady(latestTarget)) {
      finish({ text: 'A call changed before Merge started. The merge was canceled.', type: 'error' });
      return;
    }
    registerCallControlRollback({
      event: 'add-call-conf',
      targets: [
        payload.callerUniqueId || payload.callerSipCallId,
        payload.childUniqueId || payload.childSipCallId,
        payload.callerUniqueId,
        payload.childUniqueId,
      ],
      rollback: () =>
        handleAlert({
          text: `The calls with ${started.name} were not joined. Both calls are still up — press Merge to try again.`,
          type: 'error',
        }),
    });
    now.expectConference?.([current.id, target.id]);
    now.socketEventsManager.emit('add-call-conf', { data: payload });
    finish({ text: `${started.name} answered — joining them to the call.`, type: 'success' });
  }, MERGE_SETTLE_MS);
};

const tick = () => {
  const ctx = latest;
  const current = job;
  if (!ctx || !current) return;
  const sessions = ctx.sessions || {};

  if (current.kind === 'conference') {
    const leg = sessions[current.sessionId];
    if (isTerminal(leg)) return finish();
    const present = (Array.isArray(leg?.conferenceData?.conference_members)
      ? leg!.conferenceData.conference_members
      : []
    ).some(
      (member: any) =>
        !member?.left &&
        [member?.number, member?.extension, member?.username]
          .map(participantKey)
          .includes(current.targetKey),
    );
    if (present) finish({ text: `${current.name} joined the call.`, type: 'success' });
    return;
  }

  if (current.phase === 'settling') return;

  const original = sessions[current.originalId];
  if (isTerminal(original)) {
    return finish({
      text: `Your call with the customer ended, so ${current.name} was not joined.`,
      type: 'info',
    });
  }

  const live = Object.values(sessions).filter((leg) => !isTerminal(leg));
  const newLeg = current.newId
    ? sessions[current.newId]
    : live.find((leg) => !current.knownIds.includes(leg.id)) ||
      live.find(
        (leg) =>
          leg.id !== current.originalId &&
          (normalize(leg.remoteNumber) === current.target ||
            normalize(leg.extension) === current.target ||
            (tail(current.target).length >= 7 && tail(leg.remoteNumber) === tail(current.target))),
      );

  if (!newLeg) {
    if (current.newId || Date.now() - current.startedAt > APPEAR_MS) {
      return finish({
        text: `The call to ${current.name} ended before they answered, so nothing was merged.`,
        type: 'info',
      });
    }
    return;
  }
  if (isTerminal(newLeg)) {
    return finish({
      text: `The call to ${current.name} ended before they answered, so nothing was merged.`,
      type: 'info',
    });
  }
  current.newId = newLeg.id;
  if (!isConnected(newLeg)) return;

  if (current.phase === 'calling') {
    current.phase = 'answered';
    current.answeredAt = Date.now();
  }
  /* As the Merge panel does: the call on screen is the one merged into, the
     other is brought in. */
  const active = ctx.activeSessionId ? sessions[ctx.activeSessionId] : null;
  const anchor = active && (active.id === newLeg.id || active.id === original!.id) ? active : original!;
  const other = anchor.id === newLeg.id ? original! : newLeg;
  if (!isConnected(anchor) || !isConnected(other)) return;
  mergeNow(anchor, other, current);
};

/**
 * Runs the checks while a call screen is mounted. Cheap when idle: it only
 * starts an interval while a job is pending.
 */
export const useCampaignAutoMerge = (ctx: Latest) => {
  const [version, setVersion] = useState(0);

  /* Every render hands the job the newest sessions; the timers read them. */
  useEffect(() => {
    latest = ctx;
  });

  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!job) return;
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => clearInterval(id);
  }, [version]);

  return job;
};
