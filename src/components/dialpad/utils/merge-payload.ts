import type { DialpadSession } from '@/context/dialpad-context';
import { getHeaderFirstValue } from '@/components/dialpad/session-display';

/**
 * The payload that joins two live calls into one conference.
 *
 * Extracted verbatim from dialpad-merge-list.tsx on 21 September 2026 so that
 * the "add someone to this call" flow can reuse the proven version rather than
 * carry a second, subtly different copy. The comments below are the original
 * ones and they record why each field is shaped the way it is — this logic was
 * wrong once already and cost a silent failure.
 */

/* The switch needs one leg of each call: it moves that leg together with
   whoever it is bridged to. For a call this phone dialled the record carries
   the phone's own leg as call_uuid and often no b_leg_uuid at all, so until
   5 Sep 2026 both ids went out empty, the server logged "missing UUIDs" and
   nothing happened while the panel closed as if the merge had worked. */
const legOf = (live: any) => String(live?.b_leg_uuid || live?.call_uuid || '').trim();

/* The phone always knows each call's SIP Call-ID (X-cid for calls it received);
   the server can resolve its own leg from that when the live record never
   arrived, which is the normal case for plain browser calls. */
const sipIdOf = (s: DialpadSession | null | undefined) =>
  String(
    s?.liveCallData?.sip_call_id ||
      getHeaderFirstValue(s?.headers, 'x-cid') ||
      getHeaderFirstValue(s?.headers, 'call-id') ||
      '',
  ).trim();

export type ConferenceMergePayload = {
  confId: string;
  callerUniqueId: string;
  childUniqueId: string;
  callerSipCallId: string;
  childSipCallId: string;
  direction: any;
  conferenceOwner: string;
};

export type BuildMergePayloadArgs = {
  /* The call being merged INTO - the one the agent is anchored on. */
  anchorSession: DialpadSession | null | undefined;
  /* The agent's currently active call, which is the anchor on most paths but
     not all, so both are passed rather than assumed equal. */
  currentSession: DialpadSession | null | undefined;
  /* The call being brought in. */
  targetSession: DialpadSession | null | undefined;
  conferenceId: string;
  conferenceOwner: string;
};

/**
 * Returns the payload, or a reason it cannot be built yet. The reason is the
 * important half: the switch reports call ids asynchronously, so "not yet" is a
 * normal, temporary state and must not be presented as a failure.
 */
export const buildConferenceMergePayload = ({
  anchorSession,
  currentSession,
  targetSession,
  conferenceId,
  conferenceOwner,
}: BuildMergePayloadArgs): { payload: ConferenceMergePayload; error: null } | { payload: null; error: string } => {
  const payload: ConferenceMergePayload = {
    confId: conferenceId || targetSession?.conferenceData?.conference_id || '',
    callerUniqueId:
      legOf(anchorSession?.liveCallData) || legOf(currentSession?.liveCallData),
    childUniqueId: targetSession?.conferenceData?.conference_id
      ? String(currentSession?.liveCallData?.call_uuid || '')
      : legOf(targetSession?.liveCallData) ||
        (currentSession?.liveCallData?.direction === 'inbound'
          ? String(currentSession?.liveCallData?.call_uuid || '')
          : legOf(currentSession?.liveCallData)),
    callerSipCallId: sipIdOf(anchorSession),
    childSipCallId: sipIdOf(targetSession),
    direction: currentSession?.liveCallData?.direction,
    conferenceOwner,
  };

  const callerKey = payload.callerUniqueId || payload.callerSipCallId;
  const childKey = payload.childUniqueId || payload.childSipCallId;
  if (!callerKey || !childKey || callerKey === childKey) {
    return {
      payload: null,
      error:
        'These calls cannot be merged yet: the switch has not reported both call ids. Try again in a moment.',
    };
  }

  return { payload, error: null };
};
