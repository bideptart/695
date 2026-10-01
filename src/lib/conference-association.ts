/** Match a switch conference update to this browser's SIP leg by exact IDs.
 * The switch may omit member SIP IDs, so its conference name also carries the
 * two switch leg UUIDs used to create the merge. Never match by phone number:
 * the same number can have a separate call in another tab or tenant. */
type ConferenceIdentity = {
  conference_id?: unknown;
  conferenceId?: unknown;
  confID?: unknown;
  confId?: unknown;
  sip_call_ids?: unknown;
  sip_call_id?: unknown;
  sipCallId?: unknown;
  SipCallID?: unknown;
  conference_members?: unknown;
};

const normalized = (value: unknown) => String(value ?? '').trim().toLowerCase();
const switchUuid = (value: unknown) => {
  const id = normalized(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
    ? id
    : '';
};

const conferenceIdOf = (data: ConferenceIdentity | null | undefined) => normalized(
  data?.conference_id ?? data?.conferenceId ?? data?.confID ?? data?.confId,
);

const sipIdsOf = (data: ConferenceIdentity | null | undefined) => {
  const ids = Array.isArray(data?.sip_call_ids) ? data.sip_call_ids : [];
  return [
    ...ids,
    data?.sip_call_id,
    data?.sipCallId,
    data?.SipCallID,
  ].map(normalized).filter(Boolean);
};

export const conferenceMatchesSession = (
  incoming: ConferenceIdentity,
  current: ConferenceIdentity | null | undefined,
  sessionSipIds: unknown[],
  sessionSwitchIds: unknown[],
): boolean => {
  const incomingId = conferenceIdOf(incoming);
  if (incomingId && incomingId === conferenceIdOf(current)) return true;

  const incomingSipIds = new Set(sipIdsOf(incoming));
  if ([...sipIdsOf(current), ...sessionSipIds.map(normalized).filter(Boolean)]
    .some((id) => incomingSipIds.has(id))) return true;

  const incomingSwitchIds = new Set([
    ...incomingId.split('_'),
    ...(Array.isArray(incoming.conference_members)
      ? incoming.conference_members.flatMap((member: any) => [member?.uniqueId, member?.uuid])
      : []),
  ].map(switchUuid).filter(Boolean));
  return sessionSwitchIds.map(switchUuid).filter(Boolean)
    .some((id) => incomingSwitchIds.has(id));
};
