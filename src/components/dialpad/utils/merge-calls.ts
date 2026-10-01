import type { DialpadSession } from '@/context/dialpad-context';
import { getHeaderFirstValue } from '@/components/dialpad/session-display';

/* ---------------------------------------------------------------------------
 * The merge payload, in one place.
 *
 * Until 20 Sep 2026 this lived inside dialpad-merge-list.tsx, so the only way
 * to merge two calls was to open that panel. The iPhone-style call rows merge
 * from the call screen itself, and both must send the switch exactly the same
 * thing - a second, slightly different payload would be a second, slightly
 * different bug. Moved here verbatim, comments and all.
 * ------------------------------------------------------------------------- */

export const MAX_CONFERENCE_CONNECTED_MEMBERS = 5;

/** Statuses where the two sides can actually hear each other. */
export const isConnectedSession = (session?: DialpadSession | null) =>
  ['accepted', 'confirmed'].includes(String(session?.status || '').toLowerCase());

export const isLiveSession = (session?: DialpadSession | null) =>
  Boolean(session) && !['ended', 'failed'].includes(String(session?.status || '').toLowerCase());

export const getConnectedConferenceMembersCount = (targetSession?: DialpadSession | null) => {
  const conferenceMembers = Array.isArray(targetSession?.conferenceData?.conference_members)
    ? targetSession?.conferenceData?.conference_members
    : [];
  return conferenceMembers.filter((conferenceMember: any) => !conferenceMember?.left).length;
};

// The switch needs one leg of each call: it moves that leg together with
// whoever it is bridged to. For a call this phone dialled the record carries
// the phone's own leg as call_uuid and often no b_leg_uuid at all, so until
// 5 Sep 2026 both ids went out empty, the server logged "missing UUIDs" and
// nothing happened while this panel closed as if the merge had worked.
const legOf = (live: any) => String(live?.b_leg_uuid || live?.call_uuid || '').trim();

// The phone always knows each call's SIP Call-ID (X-cid for calls it
// received); the server can resolve its own leg from that when the live
// record never arrived, which is the normal case for plain browser calls.
const sipIdOf = (s: DialpadSession | null | undefined) =>
  String(
    s?.liveCallData?.sip_call_id ||
      getHeaderFirstValue(s?.headers, 'x-cid') ||
      getHeaderFirstValue(s?.headers, 'call-id') ||
      '',
  ).trim();

export type MergeCallsPayload = {
  confId: string;
  callerUniqueId: string;
  childUniqueId: string;
  callerSipCallId: string;
  childSipCallId: string;
  direction: any;
  conferenceOwner: string;
};

export const buildMergeCallsPayload = ({
  session,
  currentSession,
  targetSession,
  conferenceOwner,
}: {
  /** The call the screen is showing (the anchor of the conference). */
  session: DialpadSession | null | undefined;
  /** The same call as the context holds it, which carries the live record. */
  currentSession: DialpadSession | null | undefined;
  /** The other call being pulled in. */
  targetSession: DialpadSession;
  conferenceOwner: string;
}): MergeCallsPayload => {
  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const anchorSession = session || currentSession;

  return {
    confId: conferenceId || targetSession?.conferenceData?.conference_id || '',
    callerUniqueId: legOf(session?.liveCallData) || legOf(currentSession?.liveCallData),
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
};

/**
 * Why this merge cannot be sent yet, or null when it can. The switch silently
 * does nothing when it cannot tell the two calls apart, so the screen checks
 * first and says so rather than closing as if it had worked.
 */
export const mergeCallsPayloadIssue = (payload: MergeCallsPayload): string | null => {
  const callerKey = payload.callerUniqueId || payload.callerSipCallId;
  const childKey = payload.childUniqueId || payload.childSipCallId;
  if (!callerKey || !childKey || callerKey === childKey) {
    return 'These calls cannot be merged yet: the switch has not reported both call ids. Try again in a moment.';
  }
  return null;
};
