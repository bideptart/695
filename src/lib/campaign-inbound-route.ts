import { numberHolder } from './campaign-number-holder';

/* Does an Inbound campaign's number actually send its calls to it?
 *
 * One answer for every screen (owner, 21 Oct 2026). The campaign page said
 * "Number not routed here - calls to +16592427181 follow the number's own
 * rule" while the list said "Running · Receiving calls" and Start had been
 * allowed, so the team sat waiting for calls the switch was sending
 * somewhere else.
 *
 * The truth is the one the campaign page has always read: the number's own
 * inbound rule in the company inventory (`forward_call_actions.call_handling
 * .business_hours`). Calls reach the campaign only while that rule is a QUEUE
 * rule pointing at the campaign's own queue (`queue_uuid`); the switch then
 * honours it while the campaign runs (dialplan campaign_routing_in_force).
 * Anything else - no number, the rule held by another campaign, the number's
 * own rule - means no call reaches the team.
 *
 * When the inventory cannot be read, nothing is claimed either way and Start
 * is not refused: "couldn't check the number".
 *
 * Pure; campaign-inbound-route.test.ts. */

export type InboundRouteState =
  | 'not_inbound'
  | 'routed'
  | 'no_number'
  | 'no_queue'
  | 'held_by_running'
  | 'held_by_other'
  | 'own_rule'
  | 'not_in_inventory'
  | 'unknown';

export type InboundRoute = {
  state: InboundRouteState;
  /** The number customers call, as "+1…", or '' when it has none. */
  number: string;
  /** The number's inventory row, when found. */
  didRow: any | null;
  /** The campaign that holds the number instead, when one does. */
  holderName: string;
  /** true: calls reach this campaign. false: they do not. null: not known. */
  receives: boolean | null;
  /** Start / Resume must be refused (an inbound campaign only). */
  blocksStart: boolean;
  /** "Send its calls to this team" can put it right in one click. */
  canFix: boolean;
  /** Why Start is refused, with what to do: for a tooltip or a notice. */
  reason: string;
  /** Where the calls go instead, in one sentence with no instruction - for
      a campaign that is already running. '' when routed. */
  where: string;
  /** A few words for a status line: "its number follows its own rule". */
  short: string;
};

const parse = (raw: unknown): any => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
};

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');

export const isInboundCampaign = (campaign: any): boolean =>
  String(campaign?.dialMethod ?? campaign?.campaignType ?? '')
    .trim()
    .toUpperCase() === 'INBOUND';

/** The number an Inbound campaign takes calls on, as stored. */
export const inboundNumberOf = (campaign: any): string =>
  String(
    campaign?.settings?.inbound?.did_number || (Array.isArray(campaign?.callerId) ? campaign.callerId[0] : '') || '',
  ).trim();

const shown = (number: string): string => {
  const digits = digitsOf(number);
  return digits ? `+${digits}` : '';
};

/** The inventory row for a number, matched on its digits. */
export const findDidRowFor = (inventory: any[], number: unknown): any | null => {
  const digits = digitsOf(number);
  if (!digits) return null;
  return (Array.isArray(inventory) ? inventory : []).find((row: any) => digitsOf(row?.did_number) === digits) || null;
};

/** The number's inbound rule (business hours), or null. */
export const numberRuleOf = (didRow: any): Record<string, any> | null => {
  const rule = parse(didRow?.forward_call_actions)?.call_handling?.business_hours;
  return rule && typeof rule === 'object' ? rule : null;
};

/** Is the number's rule a queue rule pointing at this queue? */
export const ruleSendsToQueue = (didRow: any, queueUuid: unknown): boolean => {
  const rule = numberRuleOf(didRow);
  const queue = String(queueUuid ?? '').trim();
  return Boolean(rule && String(rule.type).toUpperCase() === 'QUEUE' && queue && String(rule.value) === queue);
};

const queueExtensionOf = (campaign: any): string =>
  String(campaign?.queue_extension || String(campaign?.queue || '').split('@')[0] || '').trim();

/**
 * Is the number's rule pointing at this campaign's team? By its queue id
 * when the record carries one (the campaign page reads the full record);
 * a list row that carries only the queue's extension is matched on that.
 */
export const ruleSendsToCampaign = (didRow: any, campaign: any): boolean => {
  const queueUuid = String(campaign?.queue_uuid || '').trim();
  if (queueUuid) return ruleSendsToQueue(didRow, queueUuid);
  const rule = numberRuleOf(didRow);
  const ext = queueExtensionOf(campaign);
  return Boolean(
    rule && String(rule.type).toUpperCase() === 'QUEUE' && ext && String(rule.extension || '').trim() === ext,
  );
};

const route = (state: InboundRouteState, o: Partial<InboundRoute> = {}): InboundRoute => ({
  state,
  number: '',
  didRow: null,
  holderName: '',
  receives: null,
  blocksStart: false,
  canFix: false,
  reason: '',
  where: '',
  short: '',
  ...o,
});

export type InboundRouteInput = {
  campaign: any;
  /** The company's numbers (allNumbersList rows). */
  inventory: any[] | null | undefined;
  /** False while the numbers are loading or could not be read. */
  inventoryKnown: boolean;
  /** False when the list may be cut short (a page limit was reached), so a
      number missing from it is not proof it is not the company's. */
  inventoryComplete?: boolean;
  /** Every campaign of the company, to name the one holding the number. */
  campaigns?: any[] | null;
  /** A change made a moment ago that the inventory has not caught up with. */
  routedOverride?: boolean | null;
};

export const inboundRouteOf = (input: InboundRouteInput): InboundRoute => {
  const campaign = input.campaign || {};
  if (!isInboundCampaign(campaign)) return route('not_inbound', { receives: null });

  const raw = inboundNumberOf(campaign);
  const number = shown(raw);
  if (!number) {
    return route('no_number', {
      receives: false,
      blocksStart: true,
      reason: 'This inbound campaign has no number to take calls on. Edit it and choose one before starting it.',
      where: 'This inbound campaign has no number to take calls on.',
      short: 'it has no number',
    });
  }

  if (input.routedOverride === true) {
    return route('routed', { number, didRow: findDidRowFor(input.inventory || [], raw), receives: true });
  }

  if (!input.inventoryKnown) {
    return route('unknown', {
      number,
      receives: null,
      reason: `Couldn't check the number: where calls to ${number} go could not be read just now.`,
      where: `Couldn't check the number: where calls to ${number} go could not be read just now.`,
      short: "couldn't check the number",
    });
  }

  const didRow = findDidRowFor(input.inventory || [], raw);
  if (!didRow) {
    if (input.inventoryComplete === false) {
      return route('unknown', {
        number,
        receives: null,
        reason: `Couldn't check the number: ${number} was not in the part of the number list that was read.`,
        where: `Couldn't check the number: ${number} was not in the part of the number list that was read.`,
        short: "couldn't check the number",
      });
    }
    return route('not_in_inventory', {
      number,
      receives: false,
      blocksStart: true,
      reason: `${number} is not one of the company's numbers, so its calls cannot reach this campaign. Edit it and choose another number.`,
      where: `${number} is not one of the company's numbers, so its calls cannot reach this campaign.`,
      short: 'its number is not in the inventory',
    });
  }

  const queueUuid = String(campaign?.queue_uuid || '').trim();
  if (input.routedOverride !== false && ruleSendsToCampaign(didRow, campaign)) {
    return route('routed', { number, didRow, receives: true });
  }

  if (!queueUuid && !queueExtensionOf(campaign)) {
    return route('no_queue', {
      number,
      didRow,
      receives: false,
      blocksStart: true,
      reason: `This campaign has no team queue yet, so calls to ${number} cannot be sent to it. Save the campaign again to create its team.`,
      where: `This campaign has no team queue, so calls to ${number} cannot reach it.`,
      short: 'it has no team queue',
    });
  }

  const holder = input.routedOverride === false ? null : numberHolder(didRow, input.campaigns || [], {
    campaignId: String(campaign?._id || ''),
    queueUuid: queueUuid || null,
  });
  if (holder?.running) {
    return route('held_by_running', {
      number,
      didRow,
      holderName: holder.name,
      receives: false,
      blocksStart: true,
      reason: `Calls to ${number} go to ${holder.name}, which is running. Pause ${holder.name} or give this campaign another number before starting it.`,
      where: `Calls to ${number} go to ${holder.name}, which is running, so this campaign gets none.`,
      short: `its number sends calls to ${holder.name}`,
    });
  }
  if (holder) {
    return route('held_by_other', {
      number,
      didRow,
      holderName: holder.name,
      receives: false,
      blocksStart: true,
      canFix: true,
      reason: `Calls to ${number} are set to go to ${holder.name}, not to this campaign. Send its calls to this team, then start.`,
      where: `Calls to ${number} are set to go to ${holder.name}, not to this campaign.`,
      short: `its number is set to ${holder.name}`,
    });
  }
  return route('own_rule', {
    number,
    didRow,
    receives: false,
    blocksStart: true,
    canFix: true,
    reason: `Calls to ${number} follow the number's own rule, not this campaign. Send its calls to this team, then start.`,
      where: `Calls to ${number} follow the number's own rule, not this campaign.`,
    short: "its number follows its own rule",
  });
};

/** Why Start / Resume is refused for this campaign, or '' when it is not. */
export const inboundStartBlock = (r: InboundRoute): string => (r.blocksStart ? r.reason : '');
