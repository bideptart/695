import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Merge as MergeIcon, Phone, PhoneOff, Users } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { UNKNOWN_CALLER } from '@/lib/call-party-name';
import { stageInitials } from './dialpad-campaign-stage-head';
import { useCallPartyName } from './use-call-party-name';
import './dialpad-calls-in-progress.css';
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
 *
 * 20 Oct 2026 (owner): "Calls on your line" - each row says who, their
 * number and talk time, a state chip (On hold / Talking), and labelled
 * Switch and End buttons of one size; the single Merge says what it does
 * ("Everyone joins one conference call") and its progress or failure is
 * written under it. It is the only Merge on the campaign call screen (the
 * dock's second Merge is gone). Same request as before.
 * ------------------------------------------------------------------------- */

type DialpadCallsInProgressProps = {
  /** The call the surrounding screen is showing; the anchor of a merge. */
  session: DialpadSession | null;
  /** Tighter spacing for the small floating phone. */
  compact?: boolean;
  /** Shown as a footer action once the calls are one conference. */
  onOpenConferenceMembers?: () => void;
};

type MergeNote = { tone: 'pending' | 'ok' | 'bad' | 'quiet'; text: string };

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

  /* What the merge is doing, said in this panel rather than a toast that is
     gone before it is read (20 Oct 2026). Set from the request going out,
     the switch's own reply on `conference-merge-result` (the same reply
     /phone listens to), or the request's window closing with no reply. */
  const [mergeNote, setMergeNote] = useState<MergeNote | null>(null);
  const myExtension = String(
    user?.user_info?.extension || user?.sip_credentials?.extension || user?.extension || '',
  ).trim();
  useEffect(() => {
    if (!mergeRequestedAt) return;
    setMergeNote({ tone: 'pending', text: 'Merge sent to the phone system. Joining the calls…' });
  }, [mergeRequestedAt]);
  useEffect(() => {
    if (mergingSessionId) return;
    setMergeNote((note) =>
      note?.tone === 'pending'
        ? {
            tone: 'quiet',
            text: 'No reply from the phone system. If both calls are still listed, the merge did not take.',
          }
        : note,
    );
  }, [mergingSessionId]);
  useEffect(() => {
    if (!socketEventsManager || !myExtension) return undefined;
    const onResult = (result: any) => {
      if (String(result?.requester_extension || '').trim() !== myExtension) return;
      if (!result?.ok) {
        setMergeNote({
          tone: 'bad',
          text:
            String(result?.reason || '').trim() ||
            'These calls could not be merged. Both calls are unchanged.',
        });
        return;
      }
      setMergeNote({ tone: 'ok', text: 'Merged. Everyone is joining one conference call.' });
    };
    socketEventsManager.on('conference-merge-result', onResult);
    return () => {
      socketEventsManager.off('conference-merge-result', onResult);
    };
  }, [socketEventsManager, myExtension]);

  const currentSessionId = session?.id || activeSessionId;
  const currentSession = currentSessionId ? sessions[currentSessionId] : null;
  /* A settled line is about the calls as they were; switching calls starts
     afresh. A merge still on its way keeps its line. */
  useEffect(() => {
    setMergeNote((note) => (note && note.tone !== 'pending' ? null : note));
  }, [currentSessionId]);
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
  /* The one line under the merge button: what is happening now, said
     honestly - sent, merged, refused (the switch's own reason), or no
     answer - else why Merge is not available yet, else what it does. */
  const mergeLine: { tone: MergeNote['tone'] | 'hint' | 'blocked'; text: string } | null = mergeNote
    ? mergeNote
    : singleMergeBlockedReason
      ? { tone: 'blocked', text: singleMergeBlockedReason }
      : showSingleMergeButton
        ? { tone: 'hint', text: 'Everyone joins one conference call.' }
        : null;

  return (
    <section
      className={`cx-cip${compact ? ' is-compact' : ''}`}
      aria-label="Calls on your line"
      data-calls-panel
    >
      <div className="cx-cip-head">
        <p className="cx-cip-title">Calls on your line</p>
        <span className="cx-cip-count">{liveSessions.length}</span>
        <p className="cx-cip-hint">Switch puts the other call on hold</p>
      </div>

      <ul className="cx-cip-rows">
        {liveSessions.map((liveSession) => (
          <CallRow
            key={liveSession.id}
            session={liveSession}
            isCurrent={liveSession.id === currentSessionId}
            nowTick={nowTick}
            onSwitch={() => switchActiveSession(liveSession.id)}
            onEnd={() => endCall(liveSession.id)}
            mergeAction={
              !showSingleMergeButton && liveSession.id !== currentSessionId
                ? {
                    onMerge: () => handleMerge(liveSession),
                    disabled: Boolean(mergingSessionId) || Boolean(mergeBlockedReason(liveSession)),
                    reason: mergeBlockedReason(liveSession),
                  }
                : null
            }
          />
        ))}
      </ul>

      {(showSingleMergeButton && singleMergeTarget) || mergeLine ? (
        <div className="cx-cip-foot">
          {showSingleMergeButton && singleMergeTarget ? (
            <button
              type="button"
              className="cx-cip-merge"
              onClick={() => handleMerge(singleMergeTarget)}
              disabled={Boolean(mergingSessionId) || Boolean(singleMergeBlockedReason)}
              title={singleMergeBlockedReason || 'Put everyone on both calls into one conference call'}
            >
              <MergeIcon aria-hidden="true" />
              {mergingSessionId && mergeNote?.tone === 'pending' ? 'Merging…' : 'Merge into one call'}
            </button>
          ) : null}
          {mergeLine ? (
            <p
              className={`cx-cip-note is-${mergeLine.tone}`}
              role={mergeLine.tone === 'bad' || mergeLine.tone === 'ok' ? 'status' : undefined}
            >
              {mergeLine.text}
            </p>
          ) : null}
        </div>
      ) : null}

      {isConferenceLive && onOpenConferenceMembers ? (
        <button type="button" className="cx-cip-members" onClick={onOpenConferenceMembers}>
          <Users aria-hidden="true" />
          Who is in the conference
        </button>
      ) : null}
    </section>
  );
};

type CallRowProps = {
  session: DialpadSession;
  isCurrent: boolean;
  nowTick: number;
  onSwitch: () => void;
  onEnd: () => void;
  /** Three or more calls: "merge" has to say which, so each row has one. */
  mergeAction: { onMerge: () => void; disabled: boolean; reason: string | null } | null;
};

/* One call: who, their number and how long, its state, and Switch / End. */
const CallRow = ({ session: liveSession, isCurrent, nowTick, onSwitch, onEnd, mergeAction }: CallRowProps) => {
  const displayInfo = getDialpadSessionDisplayInfo(liveSession);
  /* One label for nobody named, everywhere: "Unknown caller" and the number. */
  const name = useCallPartyName(liveSession, displayInfo.contactName);
  const displayName = name || UNKNOWN_CALLER;
  const displayNumber = displayInfo.contactNumber && displayInfo.contactNumber !== '-' ? displayInfo.contactNumber : '';
  const isConnected = isConnectedSession(liveSession);
  const talkSeconds =
    isConnected && liveSession.connectedAt ? (nowTick - liveSession.connectedAt) / 1000 : null;
  const state = liveSession.isOnHold
    ? { tone: 'hold', label: 'On hold' }
    : isConnected
      ? { tone: 'live', label: 'Talking' }
      : { tone: 'ring', label: getDialpadSessionStatusLabel(liveSession) };
  const initials = name ? stageInitials(name) : '';

  return (
    <li className={`cx-cip-row${isCurrent ? ' is-current' : ''}${liveSession.isOnHold ? ' is-held' : ''}`}>
      <button
        type="button"
        className="cx-cip-who"
        onClick={() => {
          if (!isCurrent) onSwitch();
        }}
        aria-current={isCurrent}
        title={isCurrent ? 'This is the call you are on' : `Switch to ${displayName}`}
      >
        <span className="cx-cip-av" aria-hidden="true">
          {initials || <Phone />}
        </span>
        <span className="cx-cip-id">
          <span className="cx-cip-nm">{displayName}</span>
          <span className="cx-cip-sub">
            {displayNumber && displayNumber !== displayName ? <span className="cx-cip-num">{displayNumber}</span> : null}
            {talkSeconds !== null ? <span className="cx-cip-time">{mmss(talkSeconds)}</span> : null}
          </span>
        </span>
        <span className={`cx-cip-chip is-${state.tone}`}>
          <i aria-hidden="true" />
          {state.label}
        </span>
      </button>

      <div className="cx-cip-acts">
        {isCurrent ? (
          <span className="cx-cip-here" title="This is the call you are on">
            On this call
          </span>
        ) : (
          <button
            type="button"
            className="cx-cip-act"
            onClick={onSwitch}
            title="Switch to this call and put the other one on hold"
            aria-label={`Switch to ${displayName}`}
          >
            <ArrowLeftRight aria-hidden="true" />
            Switch
          </button>
        )}
        {mergeAction ? (
          <button
            type="button"
            className="cx-cip-act"
            onClick={mergeAction.onMerge}
            disabled={mergeAction.disabled}
            title={mergeAction.reason || `Merge ${displayName} into this call`}
            aria-label={`Merge ${displayName}`}
          >
            <MergeIcon aria-hidden="true" />
            Merge
          </button>
        ) : null}
        <button
          type="button"
          className="cx-cip-act is-end"
          onClick={onEnd}
          title={`Hang up on ${displayName}`}
          aria-label={`Hang up on ${displayName}`}
        >
          <PhoneOff aria-hidden="true" />
          End
        </button>
      </div>
    </li>
  );
};

export default DialpadCallsInProgress;
