import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Merge as MergeIcon, PhoneOff, Users } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import CustomAvatar from '@/components/custom/custom-avatar';
import { handleAlert } from '@/lib/utils';
import { getDialpadSessionDisplayInfo } from '../session-display';
import { getDialpadSessionStatusLabel } from '../session-status';
import {
  buildMergeCallsPayload,
  getConnectedConferenceMembersCount,
  isConnectedSession,
  isLiveSession,
  MAX_CONFERENCE_CONNECTED_MEMBERS,
  mergeCallsPayloadIssue,
} from '../utils/merge-calls';

/* ---------------------------------------------------------------------------
 * Two calls, both on screen — the way every phone shows them.
 *
 * Built 20 Sep 2026. Before this, a second call showed only as a grey chip
 * reading "2 calls · sk hold · SK SK calling". It looked like a label, it did
 * not say which call you were talking to, there was no way to hang up just one
 * of them, and Merge lived behind its own panel with a Back button.
 *
 * One row per call. The row you are talking to is lit. Tap another row to
 * swap to it (the phone holds the one you leave, exactly as iPhone does).
 * Every row has its own End. With two calls there is one Merge button; with
 * three or more each row gets its own, because "merge" then has to say which.
 * ------------------------------------------------------------------------- */

type DialpadCallsInProgressProps = {
  /** The call the surrounding screen is showing; the anchor of a merge. */
  session: DialpadSession | null;
  /** Tighter spacing for the small floating phone. */
  compact?: boolean;
  /** Shown as a footer action once the calls are one conference. */
  onOpenConferenceMembers?: () => void;
};

const mmss = (totalSeconds: number) => {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

const DialpadCallsInProgress = ({
  session,
  compact = false,
  onOpenConferenceMembers,
}: DialpadCallsInProgressProps) => {
  const { sessions, activeSessionId, switchActiveSession, endCall } = useDialpad();
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const [mergingSessionId, setMergingSessionId] = useState<string | null>(null);
  const [mergeRequestedAt, setMergeRequestedAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const mergeNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const liveSessions = useMemo(
    () =>
      Object.values(sessions)
        .filter((liveSession) => isLiveSession(liveSession))
        .sort((left, right) => left.startedAt - right.startedAt),
    [sessions],
  );

  /* One tick a second, only while this card is on screen, so the talking
     timers move without every parent re-rendering on its own clock. */
  useEffect(() => {
    if (liveSessions.length < 2) return undefined;
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [liveSessions.length]);

  useEffect(
    () => () => {
      if (!mergeNoticeTimeoutRef.current) return;
      clearTimeout(mergeNoticeTimeoutRef.current);
      mergeNoticeTimeoutRef.current = null;
    },
    [],
  );

  const currentSessionId = session?.id || activeSessionId;
  const currentSession = currentSessionId ? sessions[currentSessionId] : null;
  if (liveSessions.length < 2) return null;

  const anchorSession = session || currentSession;
  const isAnchorConnected = isConnectedSession(anchorSession);

  const mergeBlockedReason = (targetSession: DialpadSession): string | null => {
    if (!socketEventsManager) return 'The phone system connection is down, so a merge cannot be sent.';
    if (!isAnchorConnected) return 'Merge once the call you are on is answered.';
    if (!isConnectedSession(targetSession)) return 'Merge once the other call is answered.';
    return null;
  };

  const handleMerge = (targetSession: DialpadSession) => {
    if (mergingSessionId) return;

    const blockedReason = mergeBlockedReason(targetSession);
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return;
    }

    const connectedConferenceMembers = Math.max(
      getConnectedConferenceMembersCount(session),
      getConnectedConferenceMembersCount(currentSession),
      getConnectedConferenceMembersCount(targetSession),
    );
    if (connectedConferenceMembers > MAX_CONFERENCE_CONNECTED_MEMBERS) {
      handleAlert({ text: 'Maximum conference members limit reached', type: 'error' });
      return;
    }

    const conferenceOwner = String(
      user?.user_info?.extension || user?.sip_credentials?.extension || user?.extension || '',
    ).trim();
    const payload = buildMergeCallsPayload({
      session,
      currentSession,
      targetSession,
      conferenceOwner,
    });

    const payloadIssue = mergeCallsPayloadIssue(payload);
    if (payloadIssue) {
      handleAlert({ text: payloadIssue, type: 'error' });
      return;
    }

    /* Sent straight away. The old panel waited two blind seconds first, which
       only delayed the same request and made a failure look like a hang. */
    setMergingSessionId(targetSession.id);
    setMergeRequestedAt(Date.now());
    socketEventsManager?.emit('add-call-conf', { data: payload });

    if (mergeNoticeTimeoutRef.current) clearTimeout(mergeNoticeTimeoutRef.current);
    mergeNoticeTimeoutRef.current = setTimeout(() => {
      setMergingSessionId(null);
      mergeNoticeTimeoutRef.current = null;
    }, 6000);
  };

  const otherLiveSessions = liveSessions.filter(
    (liveSession) => liveSession.id !== currentSessionId,
  );
  const showSingleMergeButton = liveSessions.length === 2 && otherLiveSessions.length === 1;
  const singleMergeTarget = showSingleMergeButton ? otherLiveSessions[0] : null;
  const singleMergeBlockedReason = singleMergeTarget ? mergeBlockedReason(singleMergeTarget) : null;
  const isConferenceLive = Boolean(session?.conferenceData?.conference_id);

  return (
    <div
      className={`rounded-xl border border-ucass-active-bg bg-white ${compact ? 'p-1.5' : 'p-2 sm:p-2.5'}`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5f789a]">
          {liveSessions.length} calls
        </p>
        <p className="text-[10px] font-medium text-[#8394ad]">Tap a call to switch to it</p>
      </div>

      <div className="space-y-1.5">
        {liveSessions.map((liveSession) => {
          const displayInfo = getDialpadSessionDisplayInfo(liveSession);
          const displayName = displayInfo.contactName;
          const displayNumber = displayInfo.contactNumber || '-';
          const isActiveRow = liveSession.id === currentSessionId;
          const isConnected = isConnectedSession(liveSession);
          const talkSeconds =
            isConnected && liveSession.connectedAt
              ? (nowTick - liveSession.connectedAt) / 1000
              : null;
          const statusLabel = liveSession.isOnHold
            ? 'On hold'
            : isConnected
              ? talkSeconds === null
                ? 'Talking'
                : mmss(talkSeconds)
              : getDialpadSessionStatusLabel(liveSession);

          return (
            <div
              key={liveSession.id}
              className={`flex items-center gap-2 rounded-xl border p-1.5 transition sm:p-2 ${
                isActiveRow
                  ? 'border-[#8ec0ff] bg-[#eef5ff]'
                  : 'border-ucass-active-bg bg-[#f8fbff]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (isActiveRow) return;
                  switchActiveSession(liveSession.id);
                }}
                aria-current={isActiveRow}
                title={isActiveRow ? 'This is the call you are on' : `Switch to ${displayName}`}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <CustomAvatar name={displayName} image="" size="30" isActivityInfo={false} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[12px] font-semibold text-[#1f2f47] sm:text-[13px]">
                      {displayName}
                    </span>
                    {isActiveRow ? (
                      <span className="shrink-0 rounded-full bg-[#1f7a4d] px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.08em] text-white">
                        On this call
                      </span>
                    ) : liveSession.isOnHold ? (
                      <span className="shrink-0 rounded-full bg-[#b46a2a] px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.08em] text-white">
                        Hold
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2">
                    <span className="truncate text-[11px] text-[#6f809a]">{displayNumber}</span>
                    <span className="shrink-0 text-[11px] font-semibold text-[#5f789a]">
                      {statusLabel}
                    </span>
                  </span>
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                {!isActiveRow ? (
                  <button
                    type="button"
                    onClick={() => switchActiveSession(liveSession.id)}
                    title="Swap to this call and hold the other one"
                    aria-label={`Swap to ${displayName}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ucass-active-bg bg-white text-[#2d466b] transition hover:bg-[#edf3ff]"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                {!showSingleMergeButton && !isActiveRow ? (
                  <button
                    type="button"
                    onClick={() => handleMerge(liveSession)}
                    disabled={Boolean(mergingSessionId) || Boolean(mergeBlockedReason(liveSession))}
                    title={mergeBlockedReason(liveSession) || `Merge ${displayName} into this call`}
                    aria-label={`Merge ${displayName}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-white transition hover:bg-primary disabled:cursor-not-allowed disabled:bg-ucass-active-bg"
                  >
                    <MergeIcon className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => endCall(liveSession.id)}
                  title={`Hang up on ${displayName}`}
                  aria-label={`Hang up on ${displayName}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#d9414f] text-white transition hover:bg-[#c2323f]"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {showSingleMergeButton && singleMergeTarget ? (
        <button
          type="button"
          onClick={() => handleMerge(singleMergeTarget)}
          disabled={Boolean(mergingSessionId) || Boolean(singleMergeBlockedReason)}
          title={singleMergeBlockedReason || 'Put both people in one conference'}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-2 py-2 text-[12px] font-semibold text-white transition hover:bg-primary disabled:cursor-not-allowed disabled:bg-ucass-active-bg sm:text-[13px]"
        >
          <MergeIcon className="h-4 w-4" />
          {mergingSessionId ? 'Merging…' : 'Merge calls'}
        </button>
      ) : null}

      {singleMergeBlockedReason && !mergingSessionId ? (
        <p className="mt-1 text-[10px] font-medium text-[#8394ad]">{singleMergeBlockedReason}</p>
      ) : null}

      {/* Honest about what has and has not happened: the request has gone to
          the phone system, and the rows above are what it has told us since. */}
      {mergingSessionId && mergeRequestedAt ? (
        <p className="mt-1 text-[10px] font-medium text-[#5f789a]">
          Merge sent to the phone system. The two calls become one conference when it answers; if
          the rows above do not change, it did not take.
        </p>
      ) : null}

      {isConferenceLive && onOpenConferenceMembers ? (
        <button
          type="button"
          onClick={onOpenConferenceMembers}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-ucass-active-bg bg-white px-2 py-1.5 text-[12px] font-semibold text-[#2d466b] transition hover:bg-[#edf3ff]"
        >
          <Users className="h-3.5 w-3.5" />
          Who is in the conference
        </button>
      ) : null}
    </div>
  );
};

export default DialpadCallsInProgress;
