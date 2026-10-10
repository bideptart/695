import type { DialpadSession } from '@/context/dialpad-context';
import {
  buildConferenceMergePayloadUnchecked,
  conferenceMergePayloadIssue,
  type ConferenceMergePayload,
} from '@/components/dialpad/utils/merge-payload';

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

export type MergeCallsPayload = ConferenceMergePayload;

/* Delegates to merge-payload.ts, the one builder every merge path uses, so the
   leg-id rules (and their fixes) cannot drift between two copies again. */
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
}): MergeCallsPayload =>
  buildConferenceMergePayloadUnchecked({
    anchorSession: session || currentSession,
    currentSession,
    targetSession,
    conferenceId: String(session?.conferenceData?.conference_id || '').trim(),
    conferenceOwner,
  });

/**
 * Why this merge cannot be sent yet, or null when it can. The switch silently
 * does nothing when it cannot tell the two calls apart, so the screen checks
 * first and says so rather than closing as if it had worked.
 */
export const mergeCallsPayloadIssue = (payload: MergeCallsPayload): string | null =>
  conferenceMergePayloadIssue(payload);
