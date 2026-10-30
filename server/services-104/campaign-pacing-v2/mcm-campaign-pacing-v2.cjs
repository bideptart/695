'use strict';
/*
 * MCM_CAMPAIGN_PACING_V2 (28 Oct 2026) - three campaign settings the wizard's
 * Calling rules step offers, made real in campaign-api's dialer.
 *
 *   dialerSetting.lead_order                 which lead is dialled / offered next
 *       oldest_due       (default, and any missing or unknown value)
 *                        startExecutionDate, createdAt, _id ascending - exactly
 *                        the order the dialer and the agents' lead buffer
 *                        always used
 *       newest           createdAt, _id descending - the lead loaded last
 *       fewest_attempts  totalCallAttempts ascending, then oldest due
 *       (there is no "highest priority": a campaign lead carries no priority
 *        field in 695, so the website shows that choice disabled)
 *
 *   dialerSetting.pacing_mode                Predictive only
 *       adaptive (default, and any missing or unknown value) - the ratio is
 *                        worked out from the answer rate, never above
 *                        max_calls_per_agent (pacing.computeCallsPerAgent,
 *                        untouched)
 *       fixed            exactly max_calls_per_agent calls per free agent;
 *                        once 5+ live answers are measured and the abandon
 *                        rate is over the campaign's cap, 1 call per agent
 *                        until it is back under. The "agents needed before
 *                        dialling ahead" floor is not applied.
 *
 *   dialerSetting.reserve_agent_before_dial  Progressive / Predictive
 *       Already read by the engine (pacing.reserveAgentsEnabled / Required):
 *       unset = on for Progressive, off for Predictive. Until this patch the
 *       campaign model did not declare it, so a save dropped it.
 *
 * Every function here is pure apart from one log line per campaign and choice.
 */
const MARK = 'MCM_CAMPAIGN_PACING_V2';

const DEFAULT_LEAD_ORDER = 'oldest_due';
const LEAD_SORTS = {
  oldest_due: { startExecutionDate: 1, createdAt: 1, _id: 1 },
  newest: { createdAt: -1, _id: -1 },
  fewest_attempts: { totalCallAttempts: 1, startExecutionDate: 1, createdAt: 1, _id: 1 },
};
const PACING_MODES = ['adaptive', 'fixed'];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

const said = new Set();
const sayOnce = (who, key, text) => {
  if (!who) return;
  const id = String(who) + '|' + key;
  if (said.has(id)) return;
  if (said.size > 5000) said.clear();
  said.add(id);
  console.log('[' + MARK + '] campaign ' + String(who) + ': ' + text);
};

function leadOrderOf(dialerSetting) {
  const value = String(dialerSetting?.lead_order ?? '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(LEAD_SORTS, value) ? value : DEFAULT_LEAD_ORDER;
}

/** The sort for choosing the next leads off the list (engine and agent buffer). */
function leadSort(dialerSetting, who) {
  const order = leadOrderOf(dialerSetting);
  if (order !== DEFAULT_LEAD_ORDER) sayOnce(who, 'order:' + order, 'lead order ' + order);
  return { ...LEAD_SORTS[order] };
}

/**
 * The order an agent's already-reserved leads are handed out in. A buffer is
 * reserved in one go (one reservedAt), so the lead order breaks the tie. The
 * default is exactly the sort that was there: reservedAt, then _id.
 */
function reservedSort(dialerSetting) {
  const order = leadOrderOf(dialerSetting);
  if (order === DEFAULT_LEAD_ORDER) return { reservedAt: 1, _id: 1 };
  return { reservedAt: 1, ...LEAD_SORTS[order] };
}

function pacingModeOf(dialerSetting) {
  const value = String(dialerSetting?.pacing_mode ?? '').trim().toLowerCase();
  return value === 'fixed' ? 'fixed' : 'adaptive';
}

const isFixed = (dialerSetting) => pacingModeOf(dialerSetting) === 'fixed';

/**
 * Calls per free agent for this tick. Adaptive hands straight to the engine's
 * own computeCallsPerAgent (passed in), so its result is the original one.
 */
function callsPerAgent(dialerSetting, counters, settings, previousAdjustment, adaptive, who) {
  if (!isFixed(dialerSetting)) return adaptive(counters, settings, previousAdjustment);
  const answered = Number(counters?.answeredLive) || 0;
  const abandoned = Number(counters?.abandoned) || 0;
  const abandonRate = answered > 0 ? abandoned / answered : 0;
  const target = (Number(settings?.targetAbandonRate) || 3) / 100;
  const ratio = clamp(Number(settings?.maxCallsPerAgent) || 1, 1, 15);
  const overCap = answered >= 5 && abandonRate > target;
  sayOnce(who, 'fixed:' + ratio + ':' + overCap,
    overCap
      ? 'fixed ratio ' + ratio + ' held at 1 call per agent: abandon rate ' + (abandonRate * 100).toFixed(1) + '% is over the ' + (target * 100).toFixed(1) + '% cap'
      : 'fixed ratio ' + ratio + ' calls per free agent');
  const adjustment = Number(previousAdjustment);
  return {
    callsPerAgent: Number((overCap ? 1 : ratio).toFixed(2)),
    adjustment: Number.isFinite(adjustment) ? adjustment : 0.8,
    connectRateUsed: null,
    fixed: true,
    overCap,
  };
}

/** Active agents as the predictive floor sees them: a fixed ratio has no floor. */
function floorAgents(dialerSetting, activeAgents) {
  return isFixed(dialerSetting) ? undefined : activeAgents;
}

function belowFloor(dialerSetting, value) {
  return isFixed(dialerSetting) ? false : value;
}

/** Told to the website with the calling rules, so it only offers what this server does. */
function features() {
  return {
    pacingV2: true,
    leadOrders: Object.keys(LEAD_SORTS),
    pacingModes: PACING_MODES.slice(),
    holdAgent: true,
  };
}

/** The three keys, declared on the campaign (and template) model's strict dialerSetting. */
function addDialerSettingPaths(schema) {
  schema.add({
    dialerSetting: {
      lead_order: { type: String, default: undefined },
      pacing_mode: { type: String, default: undefined },
      reserve_agent_before_dial: { type: Boolean, default: undefined },
    },
  });
  return schema;
}

module.exports = {
  MARK,
  DEFAULT_LEAD_ORDER,
  LEAD_SORTS,
  leadOrderOf,
  leadSort,
  reservedSort,
  pacingModeOf,
  isFixed,
  callsPerAgent,
  floorAgents,
  belowFloor,
  features,
  addDialerSettingPaths,
};
