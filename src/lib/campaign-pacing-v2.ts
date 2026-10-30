/**
 * Three campaign settings on the wizard's Calling rules step (28 Oct 2026),
 * each read by campaign-api's dialer once MCM_CAMPAIGN_PACING_V2 is installed
 * (server/services-104/apply-campaign-pacing-v2.sh):
 *
 *   dialerSetting.lead_order                 which lead is dialled / offered next
 *   dialerSetting.pacing_mode                Predictive: adaptive or fixed ratio
 *   dialerSetting.reserve_agent_before_dial  Progressive / Predictive: hold a
 *                                            free agent before each call
 *
 * Missing means "what the dialer always did", and this file mirrors the
 * server's reading of every value so the screen never says something the
 * dialer does not do. A campaign that never set them saves none of them: the
 * payload only carries a key the form actually holds.
 *
 * The server says it honours them in the calling-rules answer
 * (`dialerFeatures.pacingV2`). Without that the controls are shown disabled
 * with a "needs a server update" note, because before the patch campaign-api's
 * strict dialerSetting dropped all three on save - a setting there would have
 * done nothing.
 */

export type LeadOrder = 'oldest_due' | 'newest' | 'fewest_attempts' | 'highest_priority';
export type PacingMode = 'adaptive' | 'fixed';

export const DEFAULT_LEAD_ORDER: LeadOrder = 'oldest_due';
export const DEFAULT_PACING_MODE: PacingMode = 'adaptive';

export const LEAD_ORDER_HELP =
  'The order the campaign works through its lists, for the dialer and for agents taking leads by hand. A lead booked for a later time is held until then, whatever the order.';

export const LEAD_ORDER_CHOICES: {
  value: LeadOrder;
  label: string;
  hint: string;
  /** Why the choice cannot be picked on any server yet, when it cannot. */
  unavailable?: string;
}[] = [
  {
    value: 'oldest_due',
    label: 'Oldest due first',
    hint: 'Whichever lead has been waiting longest - loaded earliest, or due back earliest. What the dialer always did.',
  },
  {
    value: 'newest',
    label: 'Newest lead first',
    hint: 'The lead loaded most recently is called first; older leads wait until the newer ones have been tried.',
  },
  {
    value: 'fewest_attempts',
    label: 'Fewest attempts first',
    hint: 'Leads tried the fewest times go first, so every lead gets a first call before any gets another.',
  },
  {
    value: 'highest_priority',
    label: 'Highest priority first',
    hint: 'Leads marked most important go first.',
    unavailable:
      'Leads in 695 do not carry a priority yet, so this order needs a server update before it can be used.',
  },
];

export const PACING_HELP =
  'The dialer places more calls than there are free agents. Either it works the ratio out itself from the answer rate, or you set it. Keep the abandon cap where your regulations put it.';

export const PROGRESSIVE_PACING_HELP =
  'The dialer places one call for each free agent, so nobody answers to silence. Only the line ceiling applies.';

export const PACING_MODE_CHOICES: { value: PacingMode; label: string; help: string; ratioLabel: string }[] = [
  {
    value: 'adaptive',
    label: 'Adaptive',
    help: 'The dialer works out the ratio itself from the answer rate and backs off as the abandon rate rises. The number below is the most it may use.',
    ratioLabel: 'Max calls per free agent',
  },
  {
    value: 'fixed',
    label: 'Fixed ratio',
    help: 'Exactly this many calls for every free agent, every time. Over the abandon cap the dialer drops to one call per agent until the rate is back under.',
    ratioLabel: 'Dial ratio (calls per free agent)',
  },
];

export const SERVER_UPDATE_NOTE = 'Needs a server update before this can be changed.';

const mode = (dialMethod: unknown) => String(dialMethod ?? '').trim().toUpperCase();

/** Preview, Progressive and Predictive: every mode with a lead list. */
export const appliesLeadOrder = (dialMethod: unknown) =>
  ['PREVIEW', 'PROGRESSIVE', 'PREDICTIVE'].includes(mode(dialMethod));

/** Only the modes where the server places the call. */
export const appliesHoldAgent = (dialMethod: unknown) =>
  ['PROGRESSIVE', 'PREDICTIVE'].includes(mode(dialMethod));

export const appliesPacingMode = (dialMethod: unknown) => mode(dialMethod) === 'PREDICTIVE';

/** What this server says it honours (campaign calling-rules answer). */
export const pacingFeatures = (
  callingRules: any,
): { ready: boolean; leadOrders: LeadOrder[]; pacingModes: PacingMode[]; holdAgent: boolean } => {
  const features = callingRules?.dialerFeatures;
  const ready = Boolean(features && features.pacingV2 === true);
  return {
    ready,
    leadOrders: ready && Array.isArray(features.leadOrders) ? features.leadOrders.map(String) : [],
    pacingModes: ready && Array.isArray(features.pacingModes) ? features.pacingModes.map(String) : [],
    holdAgent: ready && features.holdAgent === true,
  };
};

/** The order the dialer uses for this value: an unknown or missing one is the default. */
export const leadOrderOf = (dialerSetting: any): LeadOrder => {
  const value = String(dialerSetting?.lead_order ?? '').trim().toLowerCase();
  return ['oldest_due', 'newest', 'fewest_attempts'].includes(value)
    ? (value as LeadOrder)
    : DEFAULT_LEAD_ORDER;
};

export const pacingModeOf = (dialerSetting: any): PacingMode =>
  String(dialerSetting?.pacing_mode ?? '').trim().toLowerCase() === 'fixed' ? 'fixed' : 'adaptive';

/**
 * Whether a free agent is held before each call - campaign-api's own reading
 * (pacing.reserveAgentsEnabled): unset is ON for Progressive and OFF for
 * Predictive; Preview and Inbound never hold anybody.
 */
export const holdAgentOf = (dialMethod: unknown, dialerSetting: any): boolean => {
  if (!appliesHoldAgent(dialMethod)) return false;
  const setting = dialerSetting?.reserve_agent_before_dial;
  if (setting === undefined || setting === null || setting === '') return mode(dialMethod) === 'PROGRESSIVE';
  if (typeof setting === 'string') return ['true', '1', 'yes', 'on'].includes(setting.trim().toLowerCase());
  return Boolean(setting);
};

export const holdAgentHelp = (dialMethod: unknown, on: boolean): string => {
  if (mode(dialMethod) === 'PROGRESSIVE') {
    return on
      ? 'A free agent is held before each call; with nobody free, the call is not placed.'
      : 'No agent is held before a call. One call is still placed for each free agent; whoever is free when the customer answers takes it, and the customer waits on hold if that agent was taken meanwhile.';
  }
  return on
    ? 'A free agent is held before each call when there is one; dialling ahead carries on when there is not.'
    : 'No agent is held before a call; whoever is free when the customer answers takes it.';
};

const KEYS = ['lead_order', 'pacing_mode', 'reserve_agent_before_dial'] as const;

/**
 * Only the keys the form holds, as they are. A campaign that never set them
 * sends none, so a save changes nothing about how it dials; a value saved by
 * something newer than this screen goes back untouched.
 */
export const pacingV2Fields = (dialerSetting: any): Partial<Record<(typeof KEYS)[number], any>> => {
  const out: Record<string, any> = {};
  for (const key of KEYS) {
    const value = dialerSetting?.[key];
    if (value === undefined || value === null || value === '') continue;
    if (key === 'reserve_agent_before_dial') {
      if (typeof value === 'boolean') out[key] = value;
      else if (typeof value === 'string') out[key] = ['true', '1', 'yes', 'on'].includes(value.trim().toLowerCase());
      continue;
    }
    if (typeof value === 'string') out[key] = value;
  }
  return out;
};

/** The Review step's sentences for these settings, for the campaign's mode. */
export const pacingV2Summary = (dialMethod: unknown, dialerSetting: any, ready: boolean): string[] => {
  const lines: string[] = [];
  if (appliesLeadOrder(dialMethod)) {
    const order = LEAD_ORDER_CHOICES.find((choice) => choice.value === leadOrderOf(dialerSetting));
    lines.push(`Lead order: ${String(order?.label || 'Oldest due first').toLowerCase()}.`);
  }
  if (appliesPacingMode(dialMethod)) {
    lines.push(
      pacingModeOf(dialerSetting) === 'fixed'
        ? 'Fixed ratio: the same number of calls for every free agent, dropping to one each while the abandon rate is over the cap.'
        : 'Adaptive pacing: the dialer works the ratio out from the answer rate, never above the number set.',
    );
  }
  if (appliesHoldAgent(dialMethod)) {
    lines.push(
      holdAgentOf(dialMethod, dialerSetting)
        ? 'A free agent is held before each call.'
        : 'No agent is held before a call.',
    );
  }
  if (lines.length && !ready) lines.push('These follow what the dialer does today until the server update is installed.');
  return lines;
};
