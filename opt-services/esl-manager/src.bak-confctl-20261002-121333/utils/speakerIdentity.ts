import { store, updateConfMember } from "../store";

export type SpeakerProfile = {
  callId: string;
  uniqueId?: string;
  userName: string;
  domain?: string;
  role?: "Agent" | "Customer" | "Unknown";
  joinedAt?: number;
  audioStreamId?: string | null;
  confId?: string | null;
  number?: string;
  extension?: string;
  source?: "conference-member" | "call-metadata" | "fallback";
};

const callParticipants = new Map<string, SpeakerProfile[]>();
const legParticipants = new Map<string, SpeakerProfile>();
const diarizationProfiles = new Map<string, Map<string, SpeakerProfile>>();

const normalizeProfile = (profile: SpeakerProfile): SpeakerProfile => ({
  ...profile,
  uniqueId: profile.uniqueId || profile.callId,
  userName: profile.userName || "Unknown",
  domain: profile.domain || "",
  joinedAt: profile.joinedAt || Date.now(),
  source: profile.source || "call-metadata",
});

const buildConferenceProfile = (member): SpeakerProfile => ({
  callId: member.uniqueId,
  uniqueId: member.uniqueId,
  userName: member.name || member.userName || member.uniqueId,
  domain: member.domain || "",
  role: "Unknown",
  joinedAt: member.member_joined_timestamp || Date.now(),
  audioStreamId: member.audioStreamId || null,
  confId: member.confId || null,
  number: member.userName || "",
  extension: member.userName || "",
  source: "conference-member",
});

const buildFallbackProfile = ({
  callId,
  webuser,
  user,
  domain,
}: {
  callId: string;
  webuser: string;
  user: string;
  domain?: string;
}): SpeakerProfile => ({
  callId,
  uniqueId: callId,
  userName: webuser === user ? "Agent" : "Customer",
  domain: domain || "",
  role: webuser === user ? "Agent" : "Customer",
  joinedAt: Date.now(),
  number: webuser || user || "",
  extension: webuser || "",
  source: "fallback",
});

export const registerCallParticipants = (
  sipCallId: string,
  participants: SpeakerProfile[],
) => {
  const normalizedParticipants = participants
    .filter((participant) => participant?.callId)
    .map(normalizeProfile);

  if (sipCallId) {
    callParticipants.set(sipCallId, normalizedParticipants);
  }

  normalizedParticipants.forEach((participant) => {
    legParticipants.set(participant.callId, participant);
  });
};

export const getCallParticipants = (sipCallId: string): SpeakerProfile[] => {
  return (callParticipants.get(sipCallId) || []).map((participant) => ({
    ...participant,
  }));
};

export const resolveSpeakerIdentity = ({
  callId,
  sipCallId,
  speakerIndex,
  webuser,
  user,
  domain,
}: {
  callId: string;
  sipCallId: string;
  speakerIndex?: string | null;
  webuser: string;
  user: string;
  domain?: string;
}) => {
  const normalizedSpeakerIndex =
    speakerIndex === null || speakerIndex === undefined
      ? null
      : String(speakerIndex);

  let identified = false;
  let profile: SpeakerProfile | null = null;
  let confId: string | null = null;

  if (sipCallId && normalizedSpeakerIndex !== null) {
    const mappedProfile = diarizationProfiles
      .get(sipCallId)
      ?.get(normalizedSpeakerIndex);
    if (mappedProfile) {
      profile = mappedProfile;
      confId = mappedProfile.confId || null;
    }
  }

  if (!profile && normalizedSpeakerIndex !== null) {
    const state = store.getState();
    const memberMatch = state.conferenceMembers.find(
      (member) => member.uniqueId === callId,
    );

    if (memberMatch) {
      profile = buildConferenceProfile(memberMatch);
      confId = memberMatch.confId || null;
      identified = true;

      if (sipCallId) {
        if (!diarizationProfiles.has(sipCallId)) {
          diarizationProfiles.set(sipCallId, new Map());
        }
        diarizationProfiles
          .get(sipCallId)
          .set(normalizedSpeakerIndex, profile);
      }

      store.dispatch(
        updateConfMember({
          uniqueId: memberMatch.uniqueId,
          speakerDiarizationIndex: Number.parseInt(normalizedSpeakerIndex, 10),
          isSpeaking: true,
          lastUtteranceTime: Date.now(),
        }),
      );
    }
  }

  if (!profile && callId) {
    profile = legParticipants.get(callId) || null;
  }

  if (!profile && sipCallId) {
    profile =
      (callParticipants.get(sipCallId) || []).find(
        (participant) => participant.callId === callId,
      ) || null;
  }

  if (!profile) {
    profile = buildFallbackProfile({ callId, webuser, user, domain });
  }

  return {
    speaker: profile.userName,
    speakerDetails: profile,
    speakerIndex: normalizedSpeakerIndex,
    confId,
    identified,
  };
};

export const cleanupSpeakerTracking = (
  sipCallId?: string,
  callIds: string[] = [],
) => {
  if (sipCallId) {
    callParticipants.delete(sipCallId);
    diarizationProfiles.delete(sipCallId);
  }

  callIds
    .filter(Boolean)
    .forEach((callId) => legParticipants.delete(callId));
};
