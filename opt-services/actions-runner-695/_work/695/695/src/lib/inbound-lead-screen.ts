/**
 * Where a campaign lead's inbound call is worked, and which lead list they
 * are on.
 *
 * Owner, 21 Oct 2026: an agent who has joined an Inbound campaign and is on
 * another page (Messenger) gets a call into that campaign - here from a lead
 * of ANOTHER campaign. It rings in the campaign dialer itself: the full-page
 * campaign screen opens with its offer card. A tab that lost its join, or an
 * agent already on another call, keeps the pop-up; once answered (or its
 * on-call bar is clicked) the call is worked on the campaign screen, not on
 * /phone. (20 Oct the ring stayed a pop-up off the campaign screen.)
 *
 * Pure: no fetching, no router, no clock.
 */
import { isInboundLeadCall, type InboundCampaignCall } from './inbound-campaign-call';

/** The campaign workspace: where a joined campaign's call screen lives. */
export const CAMPAIGN_SCREEN_PATH = '/campaign/my-campaigns';

/** True on the campaign workspace (`/campaign/my-campaigns`, or the older `/my-campaigns`). */
export const isCampaignScreenPath = (pathname: string | null | undefined): boolean => {
  const path = String(pathname || '').replace(/\/+$/, '');
  return path === CAMPAIGN_SCREEN_PATH || path === '/my-campaigns' || path.startsWith(`${CAMPAIGN_SCREEN_PATH}/`);
};

const isId = (value: unknown) => /^[0-9a-f]{24}$/i.test(String(value || '').trim());

export type CampaignScreenDecision = {
  /** Work this call on the full-page campaign screen. */
  open: boolean;
  /** The campaign it belongs to. */
  campaignId: string;
  /** This tab holds no joined campaign (a reload, a second window): restore
      it from the call's campaign before the screen opens, as the workspace's
      "Open dialer" does. */
  restoreJoin: boolean;
};

const NO_SCREEN: CampaignScreenDecision = { open: false, campaignId: '', restoreJoin: false };

/**
 * Is this the agent's joined Inbound campaign's call from a lead?
 *
 * The campaign is the one the caller RANG (X-CampaignUuid, or the session's
 * campaign); the lead may belong to any campaign. A tab holding no joined
 * campaign still counts: the switch offers an inbound campaign's caller only
 * to an agent seated on that campaign's queue, so the call itself says they
 * joined - this tab just forgot (the workspace restores it from the roster
 * the same way). A tab joined to a DIFFERENT campaign does not, and neither
 * does a caller who is not a lead: those keep the ordinary call screen.
 */
export const campaignScreenFor = (input: {
  call: InboundCampaignCall;
  sessionCampaignId?: string | null;
  joinedCampaignId?: string | null;
}): CampaignScreenDecision => {
  const { call } = input;
  if (!isInboundLeadCall(call)) return NO_SCREEN;
  const campaignId = [call.campaignId, input.sessionCampaignId].map((v) => String(v || '').trim()).find(isId) || '';
  if (!campaignId) return NO_SCREEN;
  const joined = String(input.joinedCampaignId || '').trim();
  if (joined && joined !== campaignId) return NO_SCREEN;
  return { open: true, campaignId, restoreJoin: !joined };
};

/**
 * Does this ringing call open the full-page campaign screen right away?
 *
 * Owner, 21 Oct 2026 (reverses 20 Oct): an agent who has JOINED an Inbound
 * campaign has its dialer open, so a call into that campaign - a lead or
 * not - is received in the campaign dialer, like a call queue whose
 * interface is the campaign screen, from whatever page they are on. Only a
 * tab that holds the join counts: a tab that lost it keeps the pop-up (its
 * Accept restores the join, `campaignScreenFor`), and a tab joined to
 * another campaign is not this campaign's seat. An agent already talking on
 * another call is not pulled off it: the ring stays a pop-up / call waiting.
 */
export const ringsOnCampaignScreen = (input: {
  call: InboundCampaignCall;
  sessionCampaignId?: string | null;
  joinedCampaignId?: string | null;
  /** Another call of this tab is connected (or dialling out). */
  otherCallLive?: boolean;
}): boolean => {
  const { call } = input;
  if (!call.inbound || input.otherCallLive) return false;
  const joined = String(input.joinedCampaignId || '').trim();
  if (!isId(joined)) return false;
  const campaignId = [call.campaignId, input.sessionCampaignId].map((v) => String(v || '').trim()).find(isId) || '';
  return campaignId === joined;
};

/**
 * While it rings off the campaign screen, does a lead's inbound call stay in
 * the pop-up? Yes, unless it rings on the campaign screen
 * (`ringsOnCampaignScreen`). On the campaign screen it is offered on the
 * full page as before. Other calls are not this rule's business: they keep
 * whatever size they had before (21 Oct 2026).
 */
export const holdsRingingPopup = (input: {
  call: InboundCampaignCall;
  pathname: string | null | undefined;
  sessionCampaignId?: string | null;
  joinedCampaignId?: string | null;
  otherCallLive?: boolean;
}): boolean =>
  isInboundLeadCall(input.call) && !isCampaignScreenPath(input.pathname) && !ringsOnCampaignScreen(input);

const idsOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value ? [value] : [])
    .map((item: any) => String(item?._id ?? item?.value ?? item?.$oid ?? item ?? '').trim())
    .filter(isId);

/**
 * The lead list(s) a lead is on, by name.
 *
 * A lead row carries no list of its own: its campaign was built from one or
 * more lead lists (campaign.groupId), so those are the lead's lists. When the
 * lead's contact names its own lists (groupMeta), only the campaign's lists
 * the contact is actually in are kept. Names come from the company's lead
 * lists; an id with no name is left out rather than shown as an id.
 */
export const leadListNames = (input: {
  campaignGroupIds: unknown;
  groups: unknown;
  contactGroupIds?: unknown;
}): string[] => {
  const campaignIds = idsOf(input.campaignGroupIds);
  const contactIds = new Set(idsOf(input.contactGroupIds));
  const narrowed = contactIds.size ? campaignIds.filter((id) => contactIds.has(id)) : [];
  const ids = narrowed.length ? narrowed : campaignIds;
  const rows: any[] = Array.isArray(input.groups) ? input.groups : [];
  const names: string[] = [];
  for (const id of ids) {
    const row = rows.find((group: any) => String(group?._id ?? group?.id ?? '') === id);
    const name = typeof row?.groupName === 'string' ? row.groupName.trim() : '';
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
};

/** "Q4 renewals", "Q4 renewals, Walk-ins", "Q4 renewals +2 more"; '' for none. */
export const listLabel = (names: string[]): string => {
  const clean = (Array.isArray(names) ? names : []).map((n) => String(n || '').trim()).filter(Boolean);
  if (clean.length > 2) return `${clean[0]} +${clean.length - 1} more`;
  return clean.join(', ');
};

/**
 * The two campaign names a lead's inbound call carries, in words: the one
 * the caller is a lead OF ("Lead of Test Campaign 1") and the one they RANG
 * ("Calling Test Inbound 2"). A switch that names no lead campaign (before
 * MCM_INBOUND_DELIVERY_V2) sent only this campaign's own leads, so the lead
 * campaign is then the one they rang. Nothing is invented: an unnamed one
 * reads "one of your campaigns", an unnamed rung campaign is left out.
 */
export const leadCallWords = (
  call: InboundCampaignCall,
  rungCampaignName?: string | null,
): { leadOf: string; calling: string } => {
  const rung = String(call.campaignName || rungCampaignName || '').trim();
  const leadCampaign = call.leadCampaignName || (call.leadCampaignId ? '' : rung);
  return {
    leadOf: `Lead of ${leadCampaign || 'one of your campaigns'}`,
    calling: rung ? `Calling ${rung}` : '',
  };
};
