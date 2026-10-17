/**
 * Which lead a campaign call is, read off the call itself.
 *
 * On a call the dialler places (Progressive, Predictive) the agent's leg is
 * not dialled to the lead: the switch rings the lead from the campaign's
 * number, then bridges the agent in. So the agent's session has the CAMPAIGN
 * number as its remote party - `remoteNumber` was "+16059713935" (the
 * campaign's caller ID) on the owner's 13 Oct test while the person on the
 * line was +919004583988. Everything keyed off `remoteNumber` then named the
 * wrong person: the stage, "their time", the saved-contact match ("Saved as
 * Loopback Test IVR", the contact that owns the campaign's own number), the
 * number put on do-not-call from the wrap-up, and the phone saved with the
 * outcome.
 *
 * Where the lead is written down (traced read-only in esl-manager
 * `CampaignController.buildExports` and the switch's queue script):
 *  - the lead leg is originated with `sip_h_X-CampaignUuid`,
 *    `X-CampaignNumberUuid` (the lead row's id), `X-ContactUuid`,
 *    `X-ContactName`, `X-ContactNumber` and `X-DisplayNumber` (the lead's
 *    phone). The queue script bridges the agent FROM that leg, and the
 *    switch copies `sip_h_*` variables onto the bridged leg, so the agent's
 *    INVITE carries them too (which is why the floating dialer already showed
 *    "Umar Ansari 919004583988" from them);
 *  - the domain's live-call feed: `call-start` / `call-answered` rows carry
 *    `campaign_number_uuid` and `called_number`, merged by `call_uuid` with
 *    the `queue-call-bridge` row that names the agent's leg
 *    (`agent_extension` = the user part of this tab's SIP contact).
 *
 * The headers first, then the call's matched live row, then the domain feed
 * as a last resort. Nothing is invented: a field that none of them carries is
 * left empty and the screen says less.
 */
import type { DialpadSession } from '@/context/dialpad-context';

type Headers = DialpadSession['headers'] | undefined;

const headerValue = (headers: Headers, extraHeaders: unknown, name: string): string => {
  const wanted = name.trim().toLowerCase();
  if (headers) {
    const entry = Object.entries(headers).find(([key]) => key.trim().toLowerCase() === wanted);
    if (entry) {
      const raw = entry[1] as unknown;
      const first = Array.isArray(raw) ? raw[0] : raw;
      const text = String(first ?? '').trim();
      if (text) return text;
    }
  }
  if (Array.isArray(extraHeaders)) {
    for (const header of extraHeaders) {
      const text = String(header || '');
      const at = text.indexOf(':');
      if (at <= 0) continue;
      if (text.slice(0, at).trim().toLowerCase() === wanted) return text.slice(at + 1).trim();
    }
  }
  return '';
};

const decode = (value: string, plusIsSpace = false): string => {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    return decodeURIComponent(plusIsSpace ? text.replace(/\+/g, '%20') : text).trim();
  } catch {
    return text;
  }
};

const isLeadId = (value: unknown): boolean => /^[0-9a-f]{24}$/i.test(String(value || '').trim());

const digitsOf = (value: unknown) => String(value || '').replace(/\D/g, '');

const isOutbound = (row: any): boolean =>
  String(row?.direction || row?.call_type || '').trim().toLowerCase() === 'outbound';

/** True when the switch or this browser marked the call as a campaign call. */
export const isCampaignCallSession = (session: DialpadSession | null | undefined): boolean => {
  if (!session) return false;
  const h = (name: string) => headerValue(session.headers, session.extraHeaders, name);
  return Boolean(
    String(session.campaignMetaData?.id || '').trim() ||
      h('x-campaignuuid') ||
      h('x-forwardtype').toUpperCase() === 'CAMPAIGN' ||
      String(session.liveCallData?.forward_type || '').toUpperCase() === 'CAMPAIGN' ||
      String(session.liveCallData?.campaign_uuid || '').trim(),
  );
};

/** A call to the agent's own number: incoming, and neither a campaign's nor
    a queue's. During a campaign session (Blended) it is not the campaign's
    call, and no campaign card may present it as one (17 Oct 2026). */
export const isDirectIncomingCall = (session: DialpadSession | null | undefined): boolean =>
  Boolean(session) &&
  String(session?.direction || '') === 'incoming' &&
  !isCampaignCallSession(session) &&
  !String((session as any)?.queueMetaData?.id || '').trim();

/** The user part of a SIP contact: "sip:bvlquupkj4@bvlquupkj4.invalid;transport=ws" -> "bvlquupkj4". */
export const sipContactUser = (sipContact: string | null | undefined): string => {
  const text = String(sipContact || '').trim().replace(/^<|>$/g, '').replace(/^sips?:/i, '');
  return text.split('@')[0].split(';')[0].trim();
};

/**
 * The domain live-call row for this agent's campaign call, when the call
 * itself names no lead: a row on this campaign that carries a lead id and was
 * bridged to this tab (its `agent_extension` is this tab's SIP contact user)
 * or to this person's extension. More than one candidate is ambiguous and
 * returns nothing - the wrong person on the card is worse than no card.
 */
export const leadRowFromLiveCalls = (
  liveCalls: unknown,
  options: { campaignId?: string; sipContact?: string; extension?: string },
): Record<string, any> | null => {
  if (!Array.isArray(liveCalls)) return null;
  const mine = new Set(
    [sipContactUser(options.sipContact), String(options.extension || '').trim()]
      .filter(Boolean)
      .map((value) => value.toLowerCase()),
  );
  if (!mine.size) return null;
  const campaignId = String(options.campaignId || '').trim();
  const rows = liveCalls.filter((row: any) => {
    if (!row || typeof row !== 'object') return false;
    if (!isLeadId(row.campaign_number_uuid)) return false;
    if (campaignId && row.campaign_uuid && String(row.campaign_uuid) !== campaignId) return false;
    const agent = String(row.agent_extension || '').trim().toLowerCase();
    return Boolean(agent) && mine.has(agent);
  });
  return rows.length === 1 ? (rows[0] as Record<string, any>) : null;
};

export type CampaignLeadIdentity = {
  /** The lead row's id (campaign_number), '' when nothing names it. */
  leadId: string;
  /** The lead's own number, '' when nothing names it. */
  number: string;
  /** The lead's name as the campaign has it, '' when nothing names it. */
  name: string;
  /** The contact the lead was made from, '' when unknown. */
  contactId: string;
};

/**
 * The lead behind a campaign session. For any other session every field is
 * ''. `liveRow` is an optional domain live-call row (see leadRowFromLiveCalls).
 */
export const campaignLeadOfSession = (
  session: DialpadSession | null | undefined,
  liveRow?: Record<string, any> | null,
): CampaignLeadIdentity => {
  const none = { leadId: '', number: '', name: '', contactId: '' };
  if (!session || !isCampaignCallSession(session)) return none;
  const h = (name: string) => headerValue(session.headers, session.extraHeaders, name);
  const live = session.liveCallData || {};
  const row = liveRow || {};

  const leadId =
    [live.campaign_number_uuid, h('x-campaignnumberuuid'), row.campaign_number_uuid].find(isLeadId) ||
    '';
  const number =
    [
      decode(h('x-contactnumber')),
      decode(h('x-displaynumber')),
      /* `called_number` is the lead only on a call the campaign placed; on a
         call INTO a campaign it is the campaign's own number. */
      isOutbound(live) ? live.called_number : '',
      isOutbound(row) ? row.called_number : '',
      h('x-originalnumber'),
    ]
      .map((value) => String(value || '').trim())
      .find((value) => digitsOf(value).length >= 5) || '';
  const name =
    decode(h('x-contactname'), true) ||
    String(live.contact_name || '').trim() ||
    String(row.contact_name || '').trim();
  const contactId = String(h('x-contactuuid') || live.contact_uuid || row.contact_uuid || '').trim();
  return { leadId: String(leadId), number, name, contactId };
};

/**
 * The number to show, save and act on for this session: the lead's own
 * number on a campaign call, otherwise what the session was dialled to or
 * from, exactly as before.
 */
export const sessionPartyNumber = (
  session: DialpadSession | null | undefined,
  liveRow?: Record<string, any> | null,
): string => {
  const lead = campaignLeadOfSession(session, liveRow);
  if (lead.number) return lead.number;
  return String(
    headerValue(session?.headers, session?.extraHeaders, 'x-originalnumber') ||
      session?.remoteNumber ||
      session?.liveCallData?.called_number ||
      '',
  ).trim();
};
