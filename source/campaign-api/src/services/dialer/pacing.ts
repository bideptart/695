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
import moment from "moment";
import "moment-timezone";

export type DialMode = "PREVIEW" | "PROGRESSIVE" | "PREDICTIVE" | "INBOUND";

export interface PacingSettings {
    /** Hard ceiling on concurrent campaign calls. 0 means no ceiling. */
    maxLines: number;
    /** Predictive only: never place more than this many calls per idle agent. */
    maxCallsPerAgent: number;
    /** Predictive only: abandon rate (percent of live answers) the campaign must stay under. */
    targetAbandonRate: number;
    /** Live answers that wait longer than this before an agent picks up count as a compliance abandon. */
    complianceAbandonSeconds: number;
    /** Never place more than this many new calls in one tick, so a burst cannot swamp the trunk. */
    perTickCap: number;
    /** Dials needed before measured rates are trusted over the defaults. */
    minSampleForRates: number;
}

export interface RunCounters {
    dialed: number;
    /** Carrier answered and the call reached the queue (a live person or a machine). */
    answeredLive: number;
    /** Reached an agent. */
    bridged: number;
    /** Answered but hung up (or timed out) before any agent took it. */
    abandoned: number;
    /** Answered by a machine (the switch hung up or left the message). */
    machine: number;
    /** Leads passed over without a call: do-not-call, no consent, outside the hours. */
    skipped: number;
    /** Reached an agent, but only after waiting longer than the compliance threshold. */
    complianceAbandoned: number;
    noAnswer: number;
    busy: number;
    failed: number;
}

export const DEFAULT_PACING: PacingSettings = {
    maxLines: 0,
    maxCallsPerAgent: 3,
    targetAbandonRate: 3,
    complianceAbandonSeconds: 2,
    perTickCap: 5,
    minSampleForRates: 10,
};

/** The most any campaign may abandon, in percent of live answers, over 30 days. */
export const MAX_ABANDON_RATE_PERCENT = 3;
/** Used until a campaign has dialled enough to measure its own connect rate. */
export const DEFAULT_CONNECT_RATE = 0.35;
/** The over-dial multiplier starts cautious and earns its way up. */
export const INITIAL_ADJUSTMENT = 0.8;
export const MIN_ADJUSTMENT = 0.3;
export const MAX_ADJUSTMENT = 1.0;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const numberOr = (value: unknown, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

export function emptyCounters(): RunCounters {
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
    };
}

/** Read the campaign's stored dialer settings into pacing settings, with safe defaults. */
export function settingsFromDialerSetting(dialerSetting: any): PacingSettings {
    const maxLines = Math.max(0, Math.floor(numberOr(dialerSetting?.max_lines, DEFAULT_PACING.maxLines)));
    const maxCallsPerAgent = clamp(
        numberOr(dialerSetting?.max_calls_per_agent, DEFAULT_PACING.maxCallsPerAgent),
        1,
        15,
    );
    /* A hard ceiling, not a form default: the FCC's abandon limit is 3 % of
       live answers per campaign per 30 days. A supervisor may set the cap
       lower, never higher, and a stored value above it is treated as 3. */
    const targetAbandonRate = clamp(
        numberOr(dialerSetting?.target_abandon_rate, DEFAULT_PACING.targetAbandonRate),
        0.1,
        MAX_ABANDON_RATE_PERCENT,
    );
    const complianceAbandonSeconds = clamp(
        numberOr(dialerSetting?.compliance_abandon_seconds, DEFAULT_PACING.complianceAbandonSeconds),
        0,
        60,
    );
    return {
        ...DEFAULT_PACING,
        maxLines,
        maxCallsPerAgent,
        targetAbandonRate,
        complianceAbandonSeconds,
    };
}

export interface Rates {
    /** live answers / dialled */
    connectRate: number;
    /** abandoned / live answers */
    abandonRate: number;
    /** (abandoned + compliance abandoned) / live answers */
    complianceAbandonRate: number;
}

export function computeRates(counters: RunCounters): Rates {
    const connectRate = counters.dialed > 0 ? counters.answeredLive / counters.dialed : 0;
    const abandonRate = counters.answeredLive > 0 ? counters.abandoned / counters.answeredLive : 0;
    const complianceAbandonRate =
        counters.answeredLive > 0
            ? (counters.abandoned + counters.complianceAbandoned) / counters.answeredLive
            : 0;
    return { connectRate, abandonRate, complianceAbandonRate };
}

/**
 * How many calls to place per idle agent in predictive mode.
 *
 * The idea: if only a third of dials reach a person, three dials per free
 * agent lands roughly one person per agent. The `adjustment` multiplier is
 * the safety margin. It shrinks whenever the abandon rate is over the cap and
 * creeps back up while the campaign is comfortably under it, so the dialer
 * backs off fast and speeds up slowly.
 */
export function computeCallsPerAgent(
    counters: RunCounters,
    settings: PacingSettings,
    previousAdjustment: number = INITIAL_ADJUSTMENT,
): { callsPerAgent: number; adjustment: number; connectRateUsed: number } {
    const { connectRate, abandonRate } = computeRates(counters);
    const trusted = counters.dialed >= settings.minSampleForRates;
    const connectRateUsed = trusted ? Math.max(connectRate, 0.05) : DEFAULT_CONNECT_RATE;

    let adjustment = clamp(previousAdjustment, MIN_ADJUSTMENT, MAX_ADJUSTMENT);
    const target = settings.targetAbandonRate / 100;
    if (counters.answeredLive >= 5) {
        if (abandonRate > target) {
            adjustment -= 0.1;
        } else if (abandonRate < target / 2) {
            adjustment += 0.05;
        }
    }
    adjustment = Number(clamp(adjustment, MIN_ADJUSTMENT, MAX_ADJUSTMENT).toFixed(2));

    const callsPerAgent = clamp(adjustment / connectRateUsed, 1, settings.maxCallsPerAgent);
    return { callsPerAgent: Number(callsPerAgent.toFixed(2)), adjustment, connectRateUsed };
}

export interface LinesInput {
    mode: DialMode;
    idleAgents: number;
    /** Calls placed that have not yet reached an agent (dialing, ringing, answered, being offered). */
    outstandingUnbridged: number;
    /** Every campaign call currently up, including ones talking to an agent. */
    linesInUse: number;
    leadsAvailable: number;
    callsPerAgent: number;
    settings: PacingSettings;
}

/** How many new calls to place right now. */
export function computeLinesToOpen(input: LinesInput): number {
    if (input.mode === "PREVIEW") return 0;
    if (input.idleAgents <= 0) return 0;

    const wanted =
        input.mode === "PROGRESSIVE"
            ? input.idleAgents
            : Math.ceil(input.idleAgents * Math.max(1, input.callsPerAgent));

    let open = wanted - input.outstandingUnbridged;
    if (input.settings.maxLines > 0) {
        open = Math.min(open, input.settings.maxLines - input.linesInUse);
    }
    open = Math.min(open, input.leadsAvailable, input.settings.perTickCap);
    return Math.max(0, Math.floor(open));
}

export type HealthState =
    | "running"
    | "waiting_for_agents"
    | "waiting_for_contacts"
    | "outside_hours"
    | "line_limit"
    | "agent_driven"
    | "paused"
    | "stopping"
    | "completed"
    | "not_started";

export interface HealthInput {
    campaignStatus: string;
    mode: DialMode;
    windowOpen: boolean;
    idleAgents: number;
    totalAgents: number;
    leadsAvailable: number;
    linesInUse: number;
    maxLines: number;
    outstanding: number;
}

/** One word for the supervisor: what is holding the campaign back right now. */
export function classifyHealth(input: HealthInput): { state: HealthState; reason: string } {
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
    if (input.mode === "PREVIEW") {
        return {
            state: "agent_driven",
            reason:
                input.totalAgents > 0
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
    if (input.idleAgents <= 0) {
        return {
            state: "waiting_for_agents",
            reason:
                input.totalAgents > 0
                    ? "Every joined agent is busy or wrapping up."
                    : "No agent has joined the campaign and gone available.",
        };
    }
    return { state: "running", reason: "Dialling normally." };
}

export interface OperatingWindow {
    open: boolean;
    reason: string;
    timezone: string;
}

/**
 * Is the campaign allowed to dial at this moment?
 *
 * Mirrors the rule the lead service already applies for agent-pulled leads:
 * the campaign's own date window, its holiday list, and the per-day hours in
 * its own timezone. A campaign with no hours configured at all is treated as
 * always open, so a campaign created without the hours tab still runs.
 */
export function operatingWindow(campaign: any, nowUtc: Date = new Date()): OperatingWindow {
    const timezone = campaign?.timezone || "UTC";
    const local = moment.utc(nowUtc).tz(timezone);
    const localDate = local.format("YYYY-MM-DD");

    if (campaign?.startDate && local.isBefore(moment.utc(campaign.startDate).tz(timezone))) {
        return { open: false, reason: "Before the campaign start date.", timezone };
    }
    if (campaign?.endDate && local.isAfter(moment.utc(campaign.endDate).tz(timezone))) {
        return { open: false, reason: "After the campaign end date.", timezone };
    }

    const hours = campaign?.settings?.operational_hours;
    const holidays: string[] = Array.isArray(hours?.holidays) ? hours.holidays : [];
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
    const start = moment.tz(`${localDate} ${dayConfig.start}`, "YYYY-MM-DD HH:mm", timezone);
    const end = moment.tz(`${localDate} ${dayConfig.end}`, "YYYY-MM-DD HH:mm", timezone);
    if (local.isBetween(start, end, null, "[]")) {
        return { open: true, reason: `Open ${dayConfig.start}-${dayConfig.end}.`, timezone };
    }
    return { open: false, reason: `Calling hours are ${dayConfig.start}-${dayConfig.end} today.`, timezone };
}

export type CallOutcome = "ANSWERED" | "ABANDONED" | "MACHINE" | "NO_ANSWER" | "BUSY" | "FAILED" | "CANCEL";

const BUSY_CAUSES = new Set(["USER_BUSY", "CALL_REJECTED", "NORMAL_CIRCUIT_CONGESTION"]);
const NO_ANSWER_CAUSES = new Set(["NO_ANSWER", "NO_USER_RESPONSE", "ALLOTTED_TIMEOUT", "ORIGINATOR_CANCEL", "PROGRESS_TIMEOUT"]);

/** Work out what happened to a campaign call from the switch's own record of it. */
export function classifyOutcome(call: {
    bridgedAt?: number | null;
    answeredAt?: number | null;
    hangupCause?: string | null;
    cancelledByEngine?: boolean;
    amdResult?: string | null;
}): CallOutcome {
    if (call.bridgedAt) return "ANSWERED";
    /* The switch listened after the answer and heard a machine: it hung up
       (or left a message) before any agent was rung. Not a person, so not
       an abandoned call and not an answered one. */
    if (String(call.amdResult || "").toUpperCase() === "MACHINE") return "MACHINE";
    if (call.answeredAt) return "ABANDONED";
    if (call.cancelledByEngine) return "CANCEL";
    const cause = String(call.hangupCause || "").toUpperCase();
    if (BUSY_CAUSES.has(cause)) return "BUSY";
    if (NO_ANSWER_CAUSES.has(cause) || cause === "NORMAL_CLEARING") return "NO_ANSWER";
    return "FAILED";
}
