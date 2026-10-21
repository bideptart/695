/**
 * Whose is this campaign lead? Read off the dialler's live board
 * ("campaign-live-stats") and, for a leg that has just ended, off the leg.
 *
 * 15 Oct 2026, Progressive, agents 8706 and 1000: the queue rang a lead
 * dialled for 8706 on BOTH agents; both browsers answered by themselves,
 * 1000's answer won and 8706's leg was cancelled ("Call completed
 * elsewhere"). 8706 was then shown a wrap-up for a call they never had, the
 * left column said "Answered" for a lead 1000 was talking to, and the work
 * list told 8706 that "1 call is waiting for you" for the lead dialled for
 * 1000. The server now rings only the agent each lead was dialled for
 * (MCM_CAMPAIGN_TARGETED_V1) and its board names the agent; this module is
 * how the screens read that:
 *
 *  - the board row's `reservedAgent` / `reservedAgentName`: who the dialler
 *    held (dialled) this lead for - a queue login, "8706@<domain>";
 *  - `agentExtension` / `agentName` (and `offeredTo`, `answeredBy`): who it
 *    is being offered to (`offering`) or is talking to (`talking`). The
 *    extension may also be a browser's SIP contact user ("j9lg1t16mp") when
 *    the switch named the leg rather than the person;
 *  - `agents.rows` on the same board: name / extension / login of everybody
 *    on the campaign, to put a name on an extension.
 *
 * Pure: no fetching, no clock. Nothing is invented - an agent the board does
 * not name is not named here either.
 */

export type CampaignMe = {
  /** This agent's extension ("8706"). */
  extension?: string | null;
  /** This tab's SIP contact ("sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws"). */
  sipContact?: string | null;
};

export type CampaignAgentRef = {
  extension: string;
  name: string;
  /** "Neel Sahani (ext 8706)", "ext 8706", or "another agent". */
  display: string;
};

export type CampaignLineOwner = {
  stage: 'dialing' | 'ringing' | 'answered' | 'offering' | 'talking' | 'ended' | 'other';
  /** Who the dialler held (dialled) this lead for, when the board says. */
  heldFor: CampaignAgentRef | null;
  heldForMe: boolean;
  /** Who it is offered to (offering) or connected to (talking) right now. */
  agent: CampaignAgentRef | null;
  /** Offered to me (offering) or connected to me (talking). */
  mine: boolean;
  /** Held for, offered to or connected to somebody else - not this agent's work. */
  forSomeoneElse: boolean;
  /** The stage in words: "Connected to you", "Connected to Neel Sahani (ext 8706)". */
  label: string;
  /** The quieter line under it: "Dialled for you", "Dialled for Neel Sahani (ext 8706)". */
  detail: string;
};

const clean = (value: unknown): string => String(value ?? '').trim();

/** "8706@1788355756574.mycountrymobile.com" -> "8706"; "sip:abc@abc.invalid;x" -> "abc". */
export const userPart = (value: unknown): string =>
  clean(value)
    .replace(/^<|>$/g, '')
    .replace(/^sips?:/i, '')
    .split('@')[0]
    .split(';')[0]
    .trim()
    .toLowerCase();

const myKeys = (me: CampaignMe): Set<string> =>
  new Set([userPart(me.extension), userPart(me.sipContact)].filter(Boolean));

/** True when an extension / login / contact user names this agent. */
export const isMe = (who: unknown, me: CampaignMe): boolean => {
  const key = userPart(who);
  return Boolean(key) && myKeys(me).has(key);
};

/* A name that is really a phone number (the event manager has put the
   campaign's caller ID in agent_name before) is not a name. */
const looksLikeNumber = (value: string): boolean => /^[+\d\s().-]{5,}$/.test(value);

const agentRef = (who: unknown, nameHint: unknown, agents: unknown): CampaignAgentRef | null => {
  const key = userPart(who);
  if (!key) return null;
  const rows: any[] = Array.isArray(agents) ? agents : [];
  const found = rows.find(
    (row) => userPart(row?.extension) === key || userPart(row?.login) === key || userPart(row?.name) === key,
  );
  let name = clean(nameHint);
  if (!name || looksLikeNumber(name) || userPart(name) === key) name = '';
  if (!name && found) {
    const rowName = clean(found?.name);
    if (rowName && !looksLikeNumber(rowName) && userPart(rowName) !== key) name = rowName;
  }
  const isExtension = /^\d{2,8}$/.test(key) || Boolean(found);
  const extension = found ? userPart(found?.extension) || key : key;
  const display = name
    ? isExtension
      ? `${name} (ext ${extension})`
      : name
    : isExtension
      ? `ext ${extension}`
      : 'another agent';
  return { extension: isExtension ? extension : '', name, display };
};

const STAGES = new Set(['dialing', 'ringing', 'answered', 'offering', 'talking', 'ended']);

/** Everything the screens say about one board row, for this agent. */
export const describeCampaignLine = (row: any, me: CampaignMe, agents?: unknown): CampaignLineOwner => {
  const status = clean(row?.status).toLowerCase();
  const stage = (STAGES.has(status) ? status : 'other') as CampaignLineOwner['stage'];
  const heldFor = agentRef(row?.reservedAgent, row?.reservedAgentName, agents);
  const heldForMe = Boolean(heldFor) && isMe(row?.reservedAgent, me);
  const agentKey =
    stage === 'talking'
      ? clean(row?.answeredBy) || clean(row?.agentExtension)
      : stage === 'offering'
        ? clean(row?.agentExtension) || clean(row?.offeredTo)
        : '';
  const agentName =
    stage === 'talking' ? row?.agentName : stage === 'offering' ? row?.agentName || row?.offeredToName : '';
  const agent = agentKey ? agentRef(agentKey, agentName, agents) : null;
  const mine = Boolean(agent) && isMe(agentKey, me);
  const forSomeoneElse = agent ? !mine : Boolean(heldFor) && !heldForMe;

  let label: string;
  switch (stage) {
    case 'talking':
      label = mine ? 'Connected to you' : agent ? `Connected to ${agent.display}` : 'Talking';
      break;
    case 'offering':
      label = mine ? 'Offered to you' : agent ? `Being offered to ${agent.display}` : 'Being offered';
      break;
    case 'answered':
      label = 'Answered';
      break;
    case 'ringing':
      label = 'Ringing';
      break;
    case 'dialing':
      label = 'Dialling';
      break;
    case 'ended':
      label = 'Ended';
      break;
    default:
      label = 'In progress';
  }
  const detail = heldFor ? (heldForMe ? 'Dialled for you' : `Dialled for ${heldFor.display}`) : '';
  return { stage, heldFor, heldForMe, agent, mine, forSomeoneElse, label, detail };
};

/** The board row a leg belongs to: by the dialler's sip id (the leg's
 *  X-cid header), else by the lead's id. Null when nothing matches. */
export const boardRowForCall = (
  rows: unknown,
  ids: { sipCallId?: string | null; leadId?: string | null },
): any | null => {
  const list: any[] = Array.isArray(rows) ? rows : [];
  const sip = clean(ids.sipCallId);
  if (sip) {
    const bySip = list.find((row) =>
      [row?.sipCallId, row?.key, row?.callId, row?.reservedCallId].some((value) => clean(value) === sip),
    );
    if (bySip) return bySip;
  }
  const lead = clean(ids.leadId);
  if (lead) {
    const byLead = list.filter((row) => clean(row?.campaignNumberId) === lead);
    /* The newest attempt at this lead. */
    if (byLead.length) {
      return byLead.reduce((best, row) => (Number(row?.dialedAt || 0) > Number(best?.dialedAt || 0) ? row : best));
    }
  }
  return null;
};

export type EndedLegFacts = {
  status?: string | null;
  direction?: string | null;
  cause?: string | null;
  sipStatusCode?: number | null;
  sipReasonHeaderText?: string | null;
  sipReasonPhrase?: string | null;
  q850Cause?: number | null;
  q850Protocol?: string | null;
  /** Set only when the switch accepted this leg's answer (JsSIP accepted / confirmed). */
  connectedAt?: number | null;
  /**
   * When the switch acknowledged this agent's answer (JsSIP `confirmed`: the
   * ACK came back). On a call that RANG here, JsSIP fires `accepted` the
   * moment this browser SENDS its 200 OK - before the switch has taken it -
   * so `connectedAt` alone cannot tell a real conversation from an answer
   * that crossed the switch's CANCEL (ring-all: a colleague's phone won a
   * moment earlier; JsSIP then ignores the CANCEL and the leg ends with a
   * BYE or "No ACK" and no reason). When the caller passes this (null
   * included), it decides whether an incoming leg was ever put through;
   * left out, `connectedAt` decides as before.
   */
  confirmedAt?: number | null;
};

const ELSEWHERE = /completed elsewhere|answered elsewhere|picked up elsewhere|lose[_ ]race/i;

/**
 * Why a campaign leg that has ended was never this agent's call, or '' when
 * it may have been (then the wrap-up is theirs).
 *
 *  - the switch cancelled it ("Call completed elsewhere", LOSE_RACE, 487):
 *    somebody else's phone was put through, or the customer left first;
 *  - an incoming leg the switch never accepted an answer for (no
 *    connectedAt): auto-answer started, nothing was ever bridged;
 *  - the board says the lead is (or was) talking to another agent.
 */
export const campaignLegNotMine = (
  leg: EndedLegFacts | null | undefined,
  board?: { row?: any; me?: CampaignMe; agents?: unknown } | null,
): string => {
  if (!leg) return '';
  const status = clean(leg.status).toLowerCase();
  if (status !== 'ended' && status !== 'failed') return '';
  const reasonText = `${clean(leg.sipReasonHeaderText)} ${clean(leg.sipReasonPhrase)}`;
  if (ELSEWHERE.test(reasonText)) return 'answered elsewhere';
  const protocol = clean(leg.q850Protocol).toUpperCase();
  if (protocol === 'SIP' && Number(leg.q850Cause) === 200) return 'answered elsewhere';
  if (protocol === 'Q.850' && Number(leg.q850Cause) === 26) return 'answered elsewhere';
  if (clean(leg.cause).toLowerCase() === 'canceled' || Number(leg.sipStatusCode) === 487) {
    return 'cancelled before it was put through';
  }
  const putThrough = leg.confirmedAt !== undefined ? Number(leg.confirmedAt) : Number(leg.connectedAt);
  if (clean(leg.direction).toLowerCase() === 'incoming' && !putThrough) {
    return 'never put through';
  }
  const row = board?.row;
  /* Only when this agent knows who they are: an unknown "me" would make
     every named agent somebody else. */
  if (row && board?.me && myKeys(board.me).size) {
    const owner = describeCampaignLine(
      { ...row, status: clean(row?.status).toLowerCase() === 'ended' && clean(row?.answeredBy) ? 'talking' : row?.status },
      board.me,
      board.agents,
    );
    if (owner.stage === 'talking' && owner.agent && !owner.mine) {
      return `answered by ${owner.agent.display}`;
    }
  }
  return '';
};

/**
 * How a campaign offer that rang here ended, for what the agent is told and
 * whether it is a missed call (owner, 21 Oct 2026: "Test Inbound 2", ring-all.
 * 1000 answered at 09:37:26.62; the switch cancelled 8706's leg with
 * LOSE_RACE in the same instant, and 8706 was handed a wrap-up for a call
 * they never had).
 *
 *  'colleague'   another phone answered it ("Call completed elsewhere",
 *                SIP;cause=200, Q.850 26 / LOSE_RACE). Not a missed call.
 *  'caller-left' the caller hung up while it rang (Q.850 487,
 *                ORIGINATOR_CANCEL). Not a missed call.
 *  'not-reached' this agent answered, but the switch never took the answer
 *                (no ACK): it crossed the CANCEL. Not a missed call either.
 *  'missed'      it rang out here (NO_ANSWER, ALLOTTED_TIMEOUT, or a cancel
 *                that says nothing) - the caller went on to the next agent.
 *  ''            it was put through: a real call, the wrap-up is theirs.
 */
export type OfferEndKind = 'colleague' | 'caller-left' | 'not-reached' | 'missed' | '';

const CALLER_LEFT = /originator[_ ]cancel/i;

export const offerEndKind = (leg: EndedLegFacts | null | undefined): OfferEndKind => {
  if (!leg) return '';
  const status = clean(leg.status).toLowerCase();
  if (status !== 'ended' && status !== 'failed') return '';
  const reasonText = `${clean(leg.sipReasonHeaderText)} ${clean(leg.sipReasonPhrase)}`;
  const protocol = clean(leg.q850Protocol).toUpperCase();
  const code = Number(leg.q850Cause);
  if (ELSEWHERE.test(reasonText)) return 'colleague';
  if (protocol === 'SIP' && code === 200) return 'colleague';
  if (protocol === 'Q.850' && code === 26) return 'colleague';
  const incoming = clean(leg.direction).toLowerCase() === 'incoming';
  const confirmed = leg.confirmedAt !== undefined ? Number(leg.confirmedAt) : Number(leg.connectedAt);
  if (incoming && confirmed) return '';
  if (protocol === 'Q.850' && code === 487) return 'caller-left';
  if (clean(leg.sipReasonHeaderText) && CALLER_LEFT.test(clean(leg.sipReasonHeaderText))) return 'caller-left';
  if (incoming && Number(leg.connectedAt) && !confirmed) return 'not-reached';
  return 'missed';
};

/**
 * What the phone does with a leg that has just ended or failed, before any
 * screen sees it. One rule for the dialpad context and its tests:
 *
 *  - an incoming leg nobody answered here is cleared (no wrap-up);
 *  - a campaign leg this agent answered but was never put through on
 *    (campaignLegNotMine) is cleared too - a colleague won the ring, or the
 *    answer crossed the switch's CANCEL;
 *  - anything else was a real call: it stays, and the wrap-up opens.
 *
 * `offerEnd` says how a cleared campaign offer ended, for the campaign
 * screen; `countAsMissed` is what the agent-duty hook is told (a ring a
 * colleague answered is not a missed call).
 */
export type EndedLegPlan = {
  notMineReason: string;
  clear: boolean;
  countAsMissed: boolean;
  offerEnd: Exclude<OfferEndKind, ''> | null;
};

export const endedLegPlan = (input: {
  facts: EndedLegFacts;
  /** isCampaignCallSession: the switch or this browser marked it a campaign call. */
  isCampaignCall: boolean;
  /** This browser answered it (Accept pressed or auto-answer), whatever the switch did. */
  answeredHere: boolean;
}): EndedLegPlan => {
  const incoming = clean(input.facts.direction).toLowerCase() === 'incoming';
  const notMineReason = incoming && input.isCampaignCall ? campaignLegNotMine(input.facts) : '';
  const unanswered = incoming && !input.answeredHere;
  const neverPutThrough = !unanswered && Boolean(notMineReason);
  const clear = unanswered || neverPutThrough;
  return {
    notMineReason,
    clear,
    countAsMissed: clear && !neverPutThrough && notMineReason !== 'answered elsewhere',
    offerEnd: clear && incoming && input.isCampaignCall ? offerEndKind(input.facts) || 'missed' : null,
  };
};
