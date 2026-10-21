/* Missed and declined inbound-campaign offers (prototype round 20): the
 * notice "Missed — …" / "You declined — …" for three seconds, and the Missed
 * figure in the header.
 *
 * The phone layer does not say "missed" for a campaign leg - an unanswered
 * campaign offer is cleared quietly (campaignLegNotMine) - so the screen
 * works it out from the calls it can see: an inbound campaign offer that was
 * ringing and is now gone, or over, without ever being answered. Declined is
 * the same end after the agent pressed Reject. A ring a colleague answered,
 * or one the caller hung up on, is not a miss: the phone layer says which
 * (INBOUND_OFFER_ENDED_EVENT) and the notice says so instead. Pure; tested
 * beside it. */

export type OfferSeen = { id: string; inbound: boolean; ringing: boolean; connected: boolean; over: boolean };

/** Ids of inbound offers that ended without being answered between two looks. */
export const unansweredOfferEnds = (before: OfferSeen[], after: OfferSeen[]): string[] => {
  const now = new Map(after.map((offer) => [offer.id, offer]));
  return before
    .filter((offer) => offer.inbound && offer.ringing && !offer.connected)
    .filter((offer) => {
      const later = now.get(offer.id);
      if (!later) return true;
      return later.over && !later.connected;
    })
    .map((offer) => offer.id);
};

export const OFFER_NOTICE_MS = 3000;

/**
 * Offers still waiting on this agent, and the ones that just ended unanswered.
 *
 * An offer stays "pending" from the moment it rings until the switch puts
 * the agent through (`connected` = the ACK came back, not merely Accept
 * pressed): an answer that crossed the switch's CANCEL - a colleague won the
 * ring-all race - goes ringing -> accepted -> gone, and was never this
 * agent's call (21 Oct 2026). A pending offer that disappears, or is over,
 * without being put through has ended.
 */
export const watchOffers = (
  pending: readonly string[],
  now: readonly OfferSeen[],
): { pending: string[]; ended: string[] } => {
  const byId = new Map(now.map((offer) => [offer.id, offer]));
  const was = new Set(pending);
  const ended = pending.filter((id) => {
    const later = byId.get(id);
    return !later || (later.over && !later.connected);
  });
  const still = now
    .filter((offer) => offer.inbound && !offer.connected && !offer.over && (offer.ringing || was.has(offer.id)))
    .map((offer) => offer.id);
  return { pending: still, ended };
};

/** The phone layer's word on how an offer ended (dialpad-context, offerEndKind). */
export const INBOUND_OFFER_ENDED_EVENT = 'mcm:inbound-offer-ended';
export type OfferEnd = 'colleague' | 'caller-left' | 'not-reached' | 'missed';
export type InboundOfferEndedDetail = { sessionId: string; kind: OfferEnd };

/** Only a ring this agent let go by is a missed call. */
export const countsAsMissed = (kind: OfferEnd | null | undefined, declined = false): boolean =>
  !declined && (!kind || kind === 'missed');

/** What the agent is told; true to what happened and what the queue does next. */
export const offerEndNotice = (
  declined: boolean,
  kind?: OfferEnd | null,
  colleagueName?: string | null,
): string => {
  if (declined) return 'You declined — the caller went back to the queue for the next free agent.';
  const name = String(colleagueName || '').trim();
  if (kind === 'colleague') return name ? `Answered by ${name}.` : 'Answered by a colleague.';
  if (kind === 'caller-left') return 'The caller hung up.';
  if (kind === 'not-reached') {
    return name ? `Answered by ${name}.` : 'Answered by a colleague before your answer reached the caller.';
  }
  return 'Missed — the caller went back to the queue for the next free agent.';
};
