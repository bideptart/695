/**
 * A customer calling INTO a campaign, read off the call itself.
 *
 * The switch (fs-xml-api, MCM_INBOUND_CAMPAIGN_V1, 15 Oct 2026) tags every
 * call that lands in a campaign's queue from outside, on the caller's channel;
 * FreeSWITCH copies those `sip_h_*` variables onto the INVITE it sends each
 * agent, so this browser sees:
 *
 *   X-CampaignInbound: 1             a customer called in (never on a call the
 *                                    dialler placed)
 *   X-CampaignRoute: NUMBER | LEAD   they dialled a number the campaign holds /
 *                                    they are one of the campaign's leads and
 *                                    dialled any company number
 *   X-CampaignUuid / -Name / -Type   the campaign (Type is its dial mode)
 *   X-ContactType: LEAD | CONTACT | UNKNOWN
 *   X-CampaignNumberUuid             their lead row, when they are THIS
 *                                    campaign's lead
 *   X-ContactUuid / X-ContactName    who they are, when known (URL-encoded)
 *   X-ContactVip: 1                  the contact is marked VIP
 *   X-ContactNumber / X-DisplayNumber  their number
 *   X-QueueEnteredAt                 when they started waiting (epoch seconds,
 *                                    the switch's clock)
 *
 * campaign-lead-identity.ts already reads the lead id, name and number; this
 * module adds what only an inbound call has. Pure: no fetching, no clock.
 */
import { headerValue, type HeaderBag } from './campaign-call-identity';

export type InboundRoute = 'NUMBER' | 'LEAD' | '';
export type InboundContactType = 'LEAD' | 'CONTACT' | 'UNKNOWN' | '';

export type InboundCampaignCall = {
  /** True only when the switch said a customer called in. */
  inbound: boolean;
  route: InboundRoute;
  contactType: InboundContactType;
  vip: boolean;
  /** When the caller started waiting, in ms on the switch's clock; null when not said. */
  enteredAtMs: number | null;
  /** The campaign's dial mode as the switch named it ("INBOUND", "PROGRESSIVE"...). */
  campaignType: string;
  /** The campaign the caller rang (X-CampaignUuid / X-CampaignName), '' when not said. */
  campaignId: string;
  campaignName: string;
  /** The campaign the caller is a lead OF - this one, or another of the
      company's (MCM_INBOUND_DELIVERY_V2: X-LeadCampaignUuid / -Name). */
  leadCampaignId: string;
  leadCampaignName: string;
  /** That lead's own row (X-LeadRowUuid), for showing their record. */
  leadRowId: string;
  leadName: string;
};

const NONE: InboundCampaignCall = {
  inbound: false,
  route: '',
  contactType: '',
  vip: false,
  enteredAtMs: null,
  campaignType: '',
  campaignId: '',
  campaignName: '',
  leadCampaignId: '',
  leadCampaignName: '',
  leadRowId: '',
  leadName: '',
};

/**
 * URL-decoded header text. Never throws: a header with a broken %-sequence
 * ("Renewals%20Q4%20%E0%A4", "Priya%ZZ") keeps the broken part as written and
 * still decodes every sequence around it, instead of showing all of it raw.
 */
export const lenientDecode = (value: string): string => {
  const text = String(value ?? '').replace(/\+/g, '%20');
  try {
    return decodeURIComponent(text).trim();
  } catch {
    /* Decode each run of %XX sequences on its own, a character (one to four
       bytes) at a time; bytes that are not valid UTF-8 stay as written. */
    const one = (bytes: string[]): string | null => {
      try {
        return decodeURIComponent(bytes.join(''));
      } catch {
        return null;
      }
    };
    return text
      .replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
        const bytes = run.match(/%[0-9a-f]{2}/gi) || [];
        let out = '';
        for (let at = 0; at < bytes.length; ) {
          let taken = 0;
          for (let size = Math.min(4, bytes.length - at); size >= 1 && !taken; size -= 1) {
            const char = one(bytes.slice(at, at + size));
            if (char !== null) {
              out += char;
              taken = size;
            }
          }
          if (!taken) {
            out += bytes[at];
            taken = 1;
          }
          at += taken;
        }
        return out;
      })
      .trim();
  }
};

const decoded = lenientDecode;

/** Headers from a SIP.js-style bag, plus `Name: value` extra-header lines. */
const read = (headers: HeaderBag, extraHeaders: unknown, name: string): string => {
  const own = headerValue(headers, name);
  if (own) return own;
  if (Array.isArray(extraHeaders)) {
    const wanted = name.trim().toLowerCase();
    for (const line of extraHeaders) {
      const text = String(line || '');
      const at = text.indexOf(':');
      if (at > 0 && text.slice(0, at).trim().toLowerCase() === wanted) return text.slice(at + 1).trim();
    }
  }
  return '';
};

const truthy = (value: string) => ['1', 'true', 'yes', 'y'].includes(value.trim().toLowerCase());

/** What the switch said about an inbound campaign call; every field empty otherwise. */
export const inboundCampaignCallOf = (headers: HeaderBag, extraHeaders?: unknown): InboundCampaignCall => {
  if (!truthy(read(headers, extraHeaders, 'x-campaigninbound'))) return NONE;
  const route = read(headers, extraHeaders, 'x-campaignroute').toUpperCase();
  const type = read(headers, extraHeaders, 'x-contacttype').toUpperCase();
  const entered = Number(read(headers, extraHeaders, 'x-queueenteredat'));
  return {
    inbound: true,
    route: route === 'NUMBER' || route === 'LEAD' ? route : '',
    contactType: type === 'LEAD' || type === 'CONTACT' || type === 'UNKNOWN' ? type : '',
    vip: truthy(read(headers, extraHeaders, 'x-contactvip')),
    /* Seconds since 1970 from the switch; anything implausible is "not said". */
    enteredAtMs: Number.isFinite(entered) && entered > 1_000_000_000 ? Math.round(entered * 1000) : null,
    campaignType: read(headers, extraHeaders, 'x-campaigntype').toUpperCase(),
    campaignId: /^[0-9a-f]{24}$/i.test(read(headers, extraHeaders, 'x-campaignuuid'))
      ? read(headers, extraHeaders, 'x-campaignuuid')
      : '',
    campaignName: decoded(read(headers, extraHeaders, 'x-campaignname')),
    leadCampaignId: read(headers, extraHeaders, 'x-leadcampaignuuid'),
    leadCampaignName: decoded(read(headers, extraHeaders, 'x-leadcampaignname')),
    leadRowId: /^[0-9a-f]{24}$/i.test(read(headers, extraHeaders, 'x-leadrowuuid'))
      ? read(headers, extraHeaders, 'x-leadrowuuid')
      : '',
    leadName: decoded(read(headers, extraHeaders, 'x-leadcontactname')),
  };
};

/** A lead of one of the company's campaigns calling in (X-ContactType: LEAD). */
export const isInboundLeadCall = (call: InboundCampaignCall): boolean =>
  call.inbound && call.contactType === 'LEAD';

/** Session-shaped convenience: `{ headers, extraHeaders }`. */
export const inboundCampaignCallOfSession = (
  session: { headers?: unknown; extraHeaders?: unknown } | null | undefined,
): InboundCampaignCall =>
  session ? inboundCampaignCallOf(session.headers as HeaderBag, session.extraHeaders) : NONE;

/**
 * How long the caller has been waiting, in whole seconds. From the switch's
 * own "started waiting" time when it sent one (`skewMs` = the switch's clock
 * minus this browser's, when known), else from when this leg started ringing
 * here. Never negative; 0 when neither is known.
 */
export const waitedSeconds = (
  call: InboundCampaignCall,
  nowMs: number,
  ringingSinceMs?: number | null,
  skewMs = 0,
): number => {
  const since = call.enteredAtMs !== null ? call.enteredAtMs - skewMs : Number(ringingSinceMs || 0);
  if (!since) return 0;
  return Math.max(0, Math.floor((nowMs - since) / 1000));
};

/** "00:41", "12:05"; an hour or more reads "1:02:05". */
export const mmss = (seconds: number): string => {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${two(m)}:${two(r)}`;
};

/**
 * Who the caller is to the campaign, in words: the offer's second line.
 * Nothing is invented - an UNKNOWN caller is a new caller, and a call the
 * switch did not describe says nothing.
 */
export const callerKind = (call: InboundCampaignCall, campaignName?: string | null): string => {
  if (!call.inbound) return '';
  const name = String(campaignName || '').trim();
  if (call.contactType === 'LEAD') {
    return call.route === 'LEAD'
      ? `one of ${name ? `${name}’s` : 'this campaign’s'} leads, calling back`
      : `a lead of ${name || 'this campaign'}`;
  }
  if (call.contactType === 'CONTACT') return 'a saved contact';
  if (call.contactType === 'UNKNOWN') return 'a new caller';
  return '';
};

/**
 * The offer's own countdown: seconds before an inbound caller is accepted by
 * itself, or null when the agent must press Accept.
 *
 * An inbound caller is OFFERED, never picked up unseen: the agent sees who it
 * is and presses Accept. The countdown used to read the campaign's
 * "Automatic answer" switch (dialerSetting.auto_answering) - but that switch
 * belongs to Progressive / Predictive (a person the dialler reached is put
 * straight through), the wizard does not show it for an Inbound campaign,
 * and every new campaign is saved with it ON (consts.ts, 2 s). So every
 * Inbound campaign accepted its callers by itself after two seconds, on
 * every agent's phone at once (owner, 21 Oct 2026, "Test Inbound 2":
 * ext 1000 answered with nobody touching it).
 *
 * The rule now: an inbound caller is accepted by itself ONLY when the
 * campaign carries its own, explicit inbound setting
 * (dialerSetting.inbound_auto_accept: { enabled: true, seconds }) that an
 * admin turned on. Neither the wizard nor the server has one today, so this
 * is null for every campaign. `auto_answering` is never read here.
 */
export const OFFER_SECONDS_DEFAULT = 8;
export const offerAutoAcceptSeconds = (dialerSetting: unknown): number | null => {
  const all = dialerSetting as Record<string, unknown> | null | undefined;
  if (!all || typeof all !== 'object') return null;
  const setting = all.inbound_auto_accept as Record<string, unknown> | null | undefined;
  if (!setting || typeof setting !== 'object') return null;
  /* Only a real "yes": a missing, string or numeric flag is not an admin's choice. */
  if (setting.enabled !== true) return null;
  const seconds = Number(setting.seconds ?? setting.timeout);
  if (!Number.isFinite(seconds) || seconds <= 0) return OFFER_SECONDS_DEFAULT;
  return Math.min(30, Math.max(2, Math.round(seconds)));
};

/**
 * May the offer's countdown accept this ring by itself now?
 *
 * Only once per ring, and never a leg that has already been answered: the
 * ringing screen is unmounted and mounted again while an answer is still
 * being set up (the leg keeps its "incoming" status until the switch says
 * accepted, so the screen picks "ringing" again), and a second answer on the
 * same leg makes JsSIP throw InvalidStateError - which, thrown from an
 * effect, replaced the whole campaign page with the router's "Error
 * Occurred" page (20 Oct 2026).
 */
export const shouldAutoAcceptOffer = (input: {
  acceptLeft: number | null;
  sessionId?: string | null;
  status?: string | null;
  hasAnswered?: boolean | null;
  alreadyAccepted: (sessionId: string) => boolean;
}): boolean => {
  const id = String(input.sessionId || '').trim();
  if (!id || input.acceptLeft === null || input.acceptLeft > 0) return false;
  if (input.hasAnswered) return false;
  if (!['incoming', 'ringing', 'connecting'].includes(String(input.status || '').toLowerCase())) return false;
  return !input.alreadyAccepted(id);
};

/** Board-row stages of a caller who is still waiting for an agent. */
export const WAITING_STAGES = new Set(['dialing', 'ringing', 'answered', 'offering']);

/**
 * The Inbound left column's figures from the dialler's live board
 * ("campaign-live-stats"): the callers still waiting, the longest wait, the
 * agents free, and how many are talking. `boardSkewMs` = the board's clock
 * minus this browser's (serverEpoch - receivedAt), so a wait is measured on
 * one clock.
 */
export type InboundBoardFigures = {
  waiting: number;
  longestWaitSeconds: number | null;
  talking: number;
  agentsFree: string;
};

export const inboundBoardFigures = (board: any, nowMs: number): InboundBoardFigures => {
  const rows: any[] = Array.isArray(board?.calls?.rows) ? board.calls.rows : [];
  const skew =
    Number.isFinite(Number(board?.serverEpoch)) && Number.isFinite(Number(board?.receivedAt))
      ? Number(board.serverEpoch) - Number(board.receivedAt)
      : 0;
  let waiting = 0;
  let talking = 0;
  let longest: number | null = null;
  for (const row of rows) {
    const stage = String(row?.status || '').toLowerCase();
    if (stage === 'talking') talking += 1;
    if (!WAITING_STAGES.has(stage)) continue;
    waiting += 1;
    const since = Number(row?.dialedAt || row?.ringingAt || 0);
    if (since > 0) {
      const waited = Math.max(0, Math.floor((nowMs - (since - skew)) / 1000));
      longest = longest === null ? waited : Math.max(longest, waited);
    }
  }
  const total = Number(board?.agents?.total) || 0;
  const free = Number(board?.agents?.idle) || 0;
  return { waiting, longestWaitSeconds: longest, talking, agentsFree: total ? `${free} of ${total}` : '' };
};

/** How long one board row's caller has waited, in seconds; null when the row says nothing. */
export const rowWaitedSeconds = (row: any, board: any, nowMs: number): number | null => {
  const since = Number(row?.dialedAt || row?.ringingAt || 0);
  if (!since) return null;
  const skew =
    Number.isFinite(Number(board?.serverEpoch)) && Number.isFinite(Number(board?.receivedAt))
      ? Number(board.serverEpoch) - Number(board.receivedAt)
      : 0;
  return Math.max(0, Math.floor((nowMs - (since - skew)) / 1000));
};
