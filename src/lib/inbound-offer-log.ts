/* Missed and declined inbound-campaign offers (prototype round 20): the
 * notice "Missed — …" / "You declined — …" for three seconds, and the Missed
 * figure in the header.
 *
 * The phone layer does not say "missed" for a campaign leg - an unanswered
 * campaign offer is cleared quietly (campaignLegNotMine) - so the screen
 * works it out from the calls it can see: an inbound campaign offer that was
 * ringing and is now gone, or over, without ever being answered. Declined is
 * the same end after the agent pressed Reject. Pure; tested beside it. */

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

/** What the agent is told; true to what the queue does next. */
export const offerEndNotice = (declined: boolean): string =>
  declined
    ? 'You declined — the caller went back to the queue for the next free agent.'
    : 'Missed — the caller went back to the queue for the next free agent.';
