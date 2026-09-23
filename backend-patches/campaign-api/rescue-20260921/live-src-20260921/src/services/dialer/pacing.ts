{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.reserveAgentsRequired = exports.reserveAgentsEnabled = exports.classifyOutcome = exports.operatingWindow = exports.classifyHealth = exports.computeLinesToOpen = exports.predictiveFloorReached = exports.computeCallsPerAgent = exports.computeRates = exports.settingsFromDialerSetting = exports.emptyCounters = exports.MAX_ADJUSTMENT = exports.MIN_ADJUSTMENT = exports.INITIAL_ADJUSTMENT = exports.DEFAULT_CONNECT_RATE = exports.MAX_ABANDON_RATE_PERCENT = exports.DEFAULT_PACING = void 0;
/**
 * Pacing rules for the outbound dialer.
 *
 * Everything in this file is a pure function of its inputs so the rules can be
 * tested without a database or a switch. The engine (DialerEngine.ts) gathers
 * the numbers and calls in here to decide how many calls to place.
 *
 * The three modes follow the industry shape:
 *
 *   PREVIEW      the agent sees the record first and places the call from
 *                their own phone. The server never dials. Zero abandons.
 *   PROGRESSIVE  the server dials exactly one contact per idle agent. A call
 *                is only placed when someone is free to take it, so abandons
 *                are rare (only when an agent goes away mid-ring).
 *   PREDICTIVE   the server dials more contacts than idle agents, betting on
 *                the fraction that will not answer. The over-dial ratio is
 *                corrected every tick from the measured connect rate and held
 *                back whenever the abandon rate breaches the campaign's cap.
 */
const moment_1 = __importDefault(__webpack_require__(/*! moment */ "moment"));
__webpack_require__(/*! moment-timezone */ "moment-timezone");
exports.DEFAULT_PACING = {
    maxLines: 0,
    maxCallsPerAgent: 3,
    targetAbandonRate: 3,
    complianceAbandonSeconds: 2,
    perTickCap: 5,
    minSampleForRates: 10,
    /* Below this many active agents a predictive campaign paces like a
       progressive one. The reference guidance is that predictive should not
       run with fewer than fifteen consistently active agents; five is the
       floor at which dialling ahead stops being statistics and becomes a
       coin toss with the customer's time. */
    minAgentsForPredictive: 5,
    dialAhead: true,
};
/** The most any campaign may abandon, in percent of live answers, over 30 days. */
exports.MAX_ABANDON_RATE_PERCENT = 3;
/** Used until a campaign has dialled enough to measure its own connect rate. */
exports.DEFAULT_CONNECT_RATE = 0.35;
/** The over-dial multiplier starts cautious and earns its way up. */
exports.INITIAL_ADJUSTMENT = 0.8;
exports.MIN_ADJUSTMENT = 0.3;
exports.MAX_ADJUSTMENT = 1.0;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const numberOr = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};
function emptyCounters() {
    return {
        dialed: 0,
        answeredLive: 0,
        bridged: 0,
        abandoned: 0,
        machine: 0,
        skipped: 0,
        complianceAbandoned: 0,
        noAnswer: 0,
        busy: 0,
        failed: 0,
        /* MCM_CARRIER_UNREACHED_V1: dials the carrier refused outright (503 /
           NORMAL_TEMPORARY_FAILURE and friends). Counted so they can be taken
           OUT of the connect-rate denominator; they are still in `dialed`. */
        unreached: 0,
    };
}
exports.emptyCounters = emptyCounters;
/** Read the campaign's stored dialer settings into pacing settings, with safe defaults. */
function settingsFromDialerSetting(dialerSetting, capPercentForJurisdiction) {
    const maxLines = Math.max(0, Math.floor(numberOr(dialerSetting?.max_lines, exports.DEFAULT_PACING.maxLines)));
    const maxCallsPerAgent = clamp(numberOr(dialerSetting?.max_calls_per_agent, exports.DEFAULT_PACING.maxCallsPerAgent), 1, 15);
    /* A hard ceiling, not a form default: the FCC's abandon limit is 3 % of
       live answers per campaign per 30 days. A supervisor may set the cap
       lower, never higher, and a stored value above it is treated as 3. */
    /* The ceiling is the campaign's jurisdiction's cap when one is given
       (it is 3 everywhere we have checked), never a form value above it. */
    const capPercent = Math.min(exports.MAX_ABANDON_RATE_PERCENT, Number(capPercentForJurisdiction) || exports.MAX_ABANDON_RATE_PERCENT);
    const targetAbandonRate = clamp(numberOr(dialerSetting?.target_abandon_rate, exports.DEFAULT_PACING.targetAbandonRate), 0.1, capPercent);
    const minAgentsForPredictive = clamp(Math.floor(numberOr(dialerSetting?.min_agents_for_predictive, exports.DEFAULT_PACING.minAgentsForPredictive)), 1, 50);
    const dialAhead = dialerSetting?.dial_ahead === undefined ? exports.DEFAULT_PACING.dialAhead : Boolean(dialerSetting.dial_ahead);
    const complianceAbandonSeconds = clamp(numberOr(dialerSetting?.compliance_abandon_seconds, exports.DEFAULT_PACING.complianceAbandonSeconds), 0, 60);
    return {
        ...exports.DEFAULT_PACING,
        maxLines,
        maxCallsPerAgent,
        targetAbandonRate,
        complianceAbandonSeconds,
        minAgentsForPredictive,
        dialAhead,
    };
}
exports.settingsFromDialerSetting = settingsFromDialerSetting;
function dialedReached(counters) {
    /* MCM_CARRIER_UNREACHED_V1: a dial the carrier refused never reached a phone, so it
       says nothing about how many people answer. Keeping it in the denominator
       drove connectRate down and computeCallsPerAgent (adjustment/connectRate)
       up, i.e. it made a predictive campaign over-dial during a carrier fault.

       THIS CHANGES LIVE PACING and it is meant to. On the shape measured
       14 Sep (100 dials, 75 refused, 10 answered) the connect rate goes
       0.10 -> 0.40 and lines per free agent go 3.00 -> 2.13, i.e. predictive
       stops sitting pinned at max_calls_per_agent whenever the carrier is
       refusing. Fewer lines, not more: over-dialling to compensate for
       calls that never rang anyone is what abandons real people the moment
       the carrier recovers.
       Old behaviour: DIALER_CONNECT_RATE_EXCLUDES_REFUSALS=0 in the
       campaign-api environment (pm2 restart campaign-api --update-env).
       Deliberately an environment switch and not a dialerSetting one:
       settingsFromDialerSetting is an anchor lane connect-delay is editing
       in the same bundle, and computeRates takes no settings argument. */
    if (String(process.env.DIALER_CONNECT_RATE_EXCLUDES_REFUSALS || "1") === "0") {
        return Math.max(0, Number(counters.dialed) || 0);
    }
    return Math.max(0, (Number(counters.dialed) || 0) - (Number(counters.unreached) || 0));
}
exports.dialedReached = dialedReached;
function computeRates(counters) {
    const reached = dialedReached(counters);
    const connectRate = reached > 0 ? counters.answeredLive / reached : 0;
    const abandonRate = counters.answeredLive > 0 ? counters.abandoned / counters.answeredLive : 0;
    const complianceAbandonRate = counters.answeredLive > 0
        ? (counters.abandoned + counters.complianceAbandoned) / counters.answeredLive
        : 0;
    return { connectRate, abandonRate, complianceAbandonRate };
}
exports.computeRates = computeRates;
/**
 * How many calls to place per idle agent in predictive mode.
 *
 * The idea: if only a third of dials reach a person, three dials per free
 * agent lands roughly one person per agent. The `adjustment` multiplier is
 * the safety margin. It shrinks whenever the abandon rate is over the cap and
 * creeps back up while the campaign is comfortably under it, so the dialer
 * backs off fast and speeds up slowly.
 */
function computeCallsPerAgent(counters, settings, previousAdjustment = exports.INITIAL_ADJUSTMENT) {
    const { connectRate, abandonRate } = computeRates(counters);
    const trusted = dialedReached(counters) >= settings.minSampleForRates; /* MCM_CARRIER_UNREACHED_V1 */
    const connectRateUsed = trusted ? Math.max(connectRate, 0.05) : exports.DEFAULT_CONNECT_RATE;
    let adjustment = clamp(previousAdjustment, exports.MIN_ADJUSTMENT, exports.MAX_ADJUSTMENT);
    const target = settings.targetAbandonRate / 100;
    if (counters.answeredLive >= 5) {
        if (abandonRate > target) {
            adjustment -= 0.1;
        }
        else if (abandonRate < target / 2) {
            adjustment += 0.05;
        }
    }
    adjustment = Number(clamp(adjustment, exports.MIN_ADJUSTMENT, exports.MAX_ADJUSTMENT).toFixed(2));
    const callsPerAgent = clamp(adjustment / connectRateUsed, 1, settings.maxCallsPerAgent);
    return { callsPerAgent: Number(callsPerAgent.toFixed(2)), adjustment, connectRateUsed };
}
exports.computeCallsPerAgent = computeCallsPerAgent;
/* B7 13 Sep: hold an agent before the customer is called */
/**
 * Should this campaign hold a free agent before it calls the customer?
 *
 * The setting is `dialerSetting.reserve_agent_before_dial`:
 *   unset  on for PROGRESSIVE, off for PREDICTIVE
 *   true   on; on PREDICTIVE it is best effort and never a brake on dial-ahead
 *   false  off
 * PREVIEW and INBOUND never hold anybody: the agent already has the record in
 * front of them, or the customer is the one calling in.
 */
function reserveAgentsEnabled(mode, dialerSetting) {
    const upperMode = String(mode ?? "").trim().toUpperCase();
    if (upperMode !== "PROGRESSIVE" && upperMode !== "PREDICTIVE")
        return false;
    const setting = dialerSetting?.reserve_agent_before_dial;
    if (setting === undefined || setting === null || setting === "")
        return upperMode === "PROGRESSIVE";
    if (typeof setting === "string")
        return ["true", "1", "yes", "on"].includes(setting.trim().toLowerCase());
    return Boolean(setting);
}
exports.reserveAgentsEnabled = reserveAgentsEnabled;
/**
 * May a call only be placed once somebody is actually held for it?
 *
 * Progressive places one call per free agent, so holding first costs nothing
 * and closes the race entirely. Predictive dials ahead of its agents on
 * purpose - by design there are fewer free people than calls - so the same
 * rule there would stop it dialling at all. On predictive the hold is best
 * effort: take one when somebody is free, dial anyway when nobody is.
 */
function reserveAgentsRequired(mode, dialerSetting) {
    return (reserveAgentsEnabled(mode, dialerSetting) &&
        String(mode ?? "").trim().toUpperCase() === "PROGRESSIVE");
}
exports.reserveAgentsRequired = reserveAgentsRequired;
/** How many new calls to place right now. */
/** Is this predictive campaign big enough to dial ahead at all? */
function predictiveFloorReached(mode, activeAgents, settings) {
    if (mode !== "PREDICTIVE")
        return false;
    /* A caller that does not say how many agents are active is not making a
       claim about staffing, so the floor cannot be judged and is not applied.
       The engine always says. */
    if (activeAgents === undefined || activeAgents === null)
        return false;
    return Number(activeAgents) < settings.minAgentsForPredictive;
}
exports.predictiveFloorReached = predictiveFloorReached;
function computeLinesToOpen(input) {
    if (input.mode === "PREVIEW")
        return 0;
    /* A predictive campaign with too few agents paces like a progressive one:
       one call per idle agent, nothing ahead. Statistics need a crowd. */
    const belowFloor = predictiveFloorReached(input.mode, input.activeAgents, input.settings);
    /* Over the abandon cap the campaign is held to one call per idle agent
       (holdToOneLine) until the windowed rate is back under it. */
    const predictive = input.mode === "PREDICTIVE" && !belowFloor && !input.holdToOneLine;
    const soonFree = predictive && input.settings.dialAhead ? Math.max(0, Number(input.soonFreeAgents) || 0) : 0;
    if (input.idleAgents + soonFree <= 0)
        return 0;
    const wanted = predictive
        ? Math.ceil((input.idleAgents + soonFree) * Math.max(1, input.callsPerAgent))
        : input.idleAgents;
    let open = wanted - input.outstandingUnbridged;
    if (input.settings.maxLines > 0) {
        open = Math.min(open, input.settings.maxLines - input.linesInUse);
    }
    open = Math.min(open, input.leadsAvailable, input.settings.perTickCap);
    return Math.max(0, Math.floor(open));
}
exports.computeLinesToOpen = computeLinesToOpen;
/** One word for the supervisor: what is holding the campaign back right now. */
function classifyHealth(input) {
    const status = String(input.campaignStatus || "").toUpperCase();
    if (status === "COMPLETED" || status === "COMPLETE") {
        return { state: "completed", reason: "Every contact has been worked." };
    }
    if (status === "NEW") {
        return { state: "not_started", reason: "The campaign has not been started yet." };
    }
    if (status === "PAUSE") {
        return input.outstanding > 0
            ? { state: "stopping", reason: `Paused. ${input.outstanding} call(s) still finishing.` }
            : { state: "paused", reason: "Paused by an administrator." };
    }
    if (!input.windowOpen) {
        return { state: "outside_hours", reason: "Outside the campaign's calling hours." };
    }
    /* An inbound line dials nobody, so "no contacts are due" is never the
       reason it is quiet. It is either staffed and receiving, or unstaffed. */
    if (input.mode === "INBOUND") {
        return input.totalAgents > 0
            ? { state: "running", reason: "Receiving calls; the team answers as they come in." }
            : { state: "waiting_for_agents", reason: "No agent has joined the line, so callers will wait or go to the closed-hours action." };
    }
    if (input.mode === "PREVIEW") {
        return {
            state: "agent_driven",
            reason: input.totalAgents > 0
                ? "Agents place each call themselves after seeing the record."
                : "No agent has joined the campaign yet.",
        };
    }
    if (input.leadsAvailable <= 0) {
        return {
            state: "waiting_for_contacts",
            reason: input.outstanding > 0 ? "No more contacts to dial; finishing the calls in progress." : "No contacts are due to be dialled right now.",
        };
    }
    if (input.maxLines > 0 && input.linesInUse >= input.maxLines) {
        return { state: "line_limit", reason: `All ${input.maxLines} allowed lines are in use.` };
    }
    if (input.overAbandonCap) {
        return { state: "abandon_cap", reason: input.abandonCapReason || "Over the abandon cap: one call per free agent until the rate is back under it." };
    }
    if (input.mode === "PREDICTIVE" && input.belowPredictiveFloor && input.idleAgents > 0) {
        return {
            state: "predictive_floor",
            reason: `Fewer than ${input.minAgentsForPredictive ?? 5} agents active, so calls are paced one per free agent until more join.`,
        };
    }
    if (input.idleAgents <= 0) {
        return {
            state: "waiting_for_agents",
            reason: input.totalAgents > 0
                ? "Every joined agent is busy or wrapping up."
                : "No agent has joined the campaign and gone available.",
        };
    }
    return { state: "running", reason: "Dialling normally." };
}
exports.classifyHealth = classifyHealth;
/**
 * Is the campaign allowed to dial at this moment?
 *
 * Mirrors the rule the lead service already applies for agent-pulled leads:
 * the campaign's own date window, its holiday list, and the per-day hours in
 * its own timezone. A campaign with no hours configured at all is treated as
 * always open, so a campaign created without the hours tab still runs.
 */
function operatingWindow(campaign, nowUtc = new Date()) {
    const timezone = campaign?.timezone || "UTC";
    const local = moment_1.default.utc(nowUtc).tz(timezone);
    const localDate = local.format("YYYY-MM-DD");
    if (campaign?.startDate && local.isBefore(moment_1.default.utc(campaign.startDate).tz(timezone))) {
        return { open: false, reason: "Before the campaign start date.", timezone };
    }
    if (campaign?.endDate && local.isAfter(moment_1.default.utc(campaign.endDate).tz(timezone))) {
        return { open: false, reason: "After the campaign end date.", timezone };
    }
    const hours = campaign?.settings?.operational_hours;
    const holidays = Array.isArray(hours?.holidays) ? hours.holidays : [];
    if (holidays.includes(localDate)) {
        return { open: false, reason: "Today is a campaign holiday.", timezone };
    }
    const dayConfig = hours?.value?.[local.format("dddd").toLowerCase()];
    if (!hours || !hours.value || typeof hours.value !== "object") {
        return { open: true, reason: "No calling hours set; open all day.", timezone };
    }
    if (!dayConfig || dayConfig.open === false) {
        return { open: false, reason: `Closed on ${local.format("dddd")}s.`, timezone };
    }
    if (!dayConfig.start || !dayConfig.end) {
        return { open: true, reason: "Open all day.", timezone };
    }
    const start = moment_1.default.tz(`${localDate} ${dayConfig.start}`, "YYYY-MM-DD HH:mm", timezone);
    const end = moment_1.default.tz(`${localDate} ${dayConfig.end}`, "YYYY-MM-DD HH:mm", timezone);
    if (local.isBetween(start, end, null, "[]")) {
        return { open: true, reason: `Open ${dayConfig.start}-${dayConfig.end}.`, timezone };
    }
    return { open: false, reason: `Calling hours are ${dayConfig.start}-${dayConfig.end} today.`, timezone };
}
exports.operatingWindow = operatingWindow;
const BUSY_CAUSES = new Set(["USER_BUSY", "CALL_REJECTED", "NORMAL_CIRCUIT_CONGESTION"]);
const NO_ANSWER_CAUSES = new Set(["NO_ANSWER", "NO_USER_RESPONSE", "ALLOTTED_TIMEOUT", "ORIGINATOR_CANCEL", "PROGRESS_TIMEOUT"]);
/* MCM_CARRIER_UNREACHED_V1: the carrier, the proxy or our own switch refused the call and
   the customer's phone never rang. Same list the lead-attempt rule already uses
   (CampaignController.FAR_END_NEVER_REACHED_CAUSES), kept here so the pacing
   module has no dependency on the controller. A call that answered, bridged or
   was cancelled by the engine is never unreached, whatever the cause says. */
const CARRIER_UNREACHED_CAUSES = new Set(["NORMAL_TEMPORARY_FAILURE", "SERVICE_UNAVAILABLE", "NETWORK_OUT_OF_ORDER", "DESTINATION_OUT_OF_ORDER", "NO_ROUTE_DESTINATION", "NO_ROUTE_TRANSIT_NET", "INCOMPATIBLE_DESTINATION", "MANDATORY_IE_MISSING", "GATEWAY_DOWN", "INVALID_GATEWAY", "CHAN_NOT_IMPLEMENTED", "RECOVERY_ON_TIMER_EXPIRE"]);
exports.CARRIER_UNREACHED_CAUSES = CARRIER_UNREACHED_CAUSES;
function carrierUnreached(call) {
    if (!call || call.bridgedAt || call.answeredAt || call.cancelledByEngine)
        return false;
    if (Number(call.talkSec) > 0)
        return false;
    return CARRIER_UNREACHED_CAUSES.has(String(call.hangupCause || "").toUpperCase());
}
exports.carrierUnreached = carrierUnreached;
/** Work out what happened to a campaign call from the switch's own record of it. */
function classifyOutcome(call) {
    if (call.bridgedAt)
        return "ANSWERED";
    /* The switch listened after the answer and heard a machine: it hung up
       (or left a message) before any agent was rung. Not a person, so not
       an abandoned call and not an answered one. */
    if (String(call.amdResult || "").toUpperCase() === "MACHINE")
        return "MACHINE";
    if (call.answeredAt)
        return "ABANDONED";
    if (call.cancelledByEngine)
        return "CANCEL";
    const cause = String(call.hangupCause || "").toUpperCase();
    if (BUSY_CAUSES.has(cause))
        return "BUSY";
    if (NO_ANSWER_CAUSES.has(cause) || cause === "NORMAL_CLEARING")
        return "NO_ANSWER";
    return "FAILED";
}
exports.classifyOutcome = classifyOutcome;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/pacing.ts?
}