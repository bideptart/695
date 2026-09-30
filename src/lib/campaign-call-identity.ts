/**
 * Which campaign a call belongs to, when the switch does not say.
 *
 * A PREVIEW campaign call is placed by this browser, so the app puts
 * `X-CampaignUuid` on its own INVITE and every screen downstream knows the
 * campaign.
 *
 * A PROGRESSIVE or PREDICTIVE call is placed by the engine. The customer's leg
 * carries `X-CampaignUuid` (esl-manager `CampaignController` sets it), but the
 * leg that reaches the AGENT is originated by the queue script, and that script
 * copies only two headers onto it:
 *
 *     X-ForwardType: CAMPAIGN
 *     X-ForwardValue: <the campaign's queue>
 *
 * There is no `X-CampaignUuid` and no `X-Queue`. So the agent's session used to
 * arrive with **neither** `campaignMetaData` nor `queueMetaData`, and every
 * screen that keys off them went quiet: no outcome chips (`sessionDispositions`
 * returns `[]` with no metadata), no wrap-up panel, no campaign name, no
 * wrap-up time, and the note had no lead to be written against. That is the
 * "after-call wrap-up is not proper" the owner reported after a server-dialled
 * call.
 *
 * The honest repair, until the switch passes the header through: on this
 * platform a server-dialled campaign call only ever reaches an agent who has
 * **joined that campaign** from this tab - the join is what writes the
 * `ring_contact` the queue script rings. So when the switch says CAMPAIGN and
 * names no campaign, the campaign this tab is joined to is the campaign.
 *
 * It is deliberately narrow. The inference is refused unless the switch itself
 * said CAMPAIGN, the tab is joined to exactly one campaign, and that campaign
 * is one the server dials. Anything else leaves the session as it was.
 *
 * The permanent fix is one line on the switch; it is written up in the
 * handover. When it lands, `campaignIdFromHeader` is non-empty and this
 * function is never consulted.
 */

export const CAMPAIGN_FORWARD_TYPE = 'CAMPAIGN';

export type HeaderBag = Record<string, string[] | string | undefined> | undefined | null;

/** First value of a header, case-insensitively; '' when absent. */
export const headerValue = (headers: HeaderBag, name: string): string => {
  if (!headers) return '';
  const wanted = name.trim().toLowerCase();
  const entry = Object.entries(headers).find(([key]) => key.trim().toLowerCase() === wanted);
  if (!entry) return '';
  const [, raw] = entry;
  if (Array.isArray(raw)) return String(raw[0] ?? '').trim();
  return String(raw ?? '').trim();
};

/** True when the switch put `X-ForwardType: CAMPAIGN` on this leg. */
export const saysCampaign = (headers: HeaderBag): boolean =>
  headerValue(headers, 'x-forwardtype').toUpperCase() === CAMPAIGN_FORWARD_TYPE;

export type CampaignAttributionInput = {
  /** Headers of the leg the switch sent us. */
  headers: HeaderBag;
  /** `X-CampaignUuid`, when the switch named the campaign itself. */
  campaignIdFromHeader?: string | null;
  /** A queue id already resolved from the headers, if any. */
  queueIdFromHeader?: string | null;
  /** The campaign this tab has joined, if any. */
  joinedCampaignId?: string | null;
  /** That campaign's dialling mode, so preview is never inferred. */
  joinedCampaignDialMethod?: string | null;
  /** `isServerDialed` from `@/lib/campaign-dial-mode`, injected so this file stays pure. */
  isServerDialed: (dialMethod?: string | null) => boolean;
};

export type CampaignAttribution = {
  /** The campaign id to hang the session on; '' when none can be claimed. */
  campaignId: string;
  /** How it was decided. Only 'joined-campaign' is an inference. */
  source: 'header' | 'joined-campaign' | 'none';
};

/**
 * The campaign a just-arrived leg belongs to.
 *
 * `header` whenever the switch said so - nothing is guessed over a stated fact.
 * `joined-campaign` only for the narrow case above. `none` leaves the session
 * exactly as it would have been before this file existed.
 */
export const attributeCampaignCall = (input: CampaignAttributionInput): CampaignAttribution => {
  const stated = String(input.campaignIdFromHeader || '').trim();
  if (stated) return { campaignId: stated, source: 'header' };

  if (!saysCampaign(input.headers)) return { campaignId: '', source: 'none' };

  const joined = String(input.joinedCampaignId || '').trim();
  if (!joined) return { campaignId: '', source: 'none' };

  /* Preview is dialled from this tab and always carries its own header, so a
     preview campaign reaching this branch means something else is going on;
     do not claim it. */
  if (!input.isServerDialed(input.joinedCampaignDialMethod)) {
    return { campaignId: '', source: 'none' };
  }

  return { campaignId: joined, source: 'joined-campaign' };
};

/**
 * A one-line note for the console, so the inference is never silent. Empty
 * string when nothing was inferred.
 */
export const attributionNote = (
  attribution: CampaignAttribution,
  forwardValue: string,
): string => {
  if (attribution.source !== 'joined-campaign') return '';
  return (
    `[campaign] the switch sent a CAMPAIGN leg (queue ${forwardValue || 'unnamed'}) without a ` +
    `campaign id; treating it as the campaign this tab joined (${attribution.campaignId}) so ` +
    'wrap-up has its outcomes and its lead'
  );
};
