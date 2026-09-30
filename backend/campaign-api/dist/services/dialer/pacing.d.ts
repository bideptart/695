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
    /** Predictive only: below this many active agents, pace one call per idle agent. */
    minAgentsForPredictive: number;
    /** Predictive only: whether to dial for agents forecast to be free soon. */
    dialAhead: boolean;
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
export declare const DEFAULT_PACING: PacingSettings;
/** The most any campaign may abandon, in percent of live answers, over 30 days. */
export declare const MAX_ABANDON_RATE_PERCENT = 3;
/** Used until a campaign has dialled enough to measure its own connect rate. */
export declare const DEFAULT_CONNECT_RATE = 0.35;
/** The over-dial multiplier starts cautious and earns its way up. */
export declare const INITIAL_ADJUSTMENT = 0.8;
export declare const MIN_ADJUSTMENT = 0.3;
export declare const MAX_ADJUSTMENT = 1;
export declare function emptyCounters(): RunCounters;
/** Read the campaign's stored dialer settings into pacing settings, with safe defaults. */
export declare function settingsFromDialerSetting(dialerSetting: any, capPercentForJurisdiction?: number): PacingSettings;
export interface Rates {
    /** live answers / dialled */
    connectRate: number;
    /** abandoned / live answers */
    abandonRate: number;
    /** (abandoned + compliance abandoned) / live answers */
    complianceAbandonRate: number;
}
export declare function computeRates(counters: RunCounters): Rates;
/**
 * How many calls to place per idle agent in predictive mode.
 *
 * The idea: if only a third of dials reach a person, three dials per free
 * agent lands roughly one person per agent. The `adjustment` multiplier is
 * the safety margin. It shrinks whenever the abandon rate is over the cap and
 * creeps back up while the campaign is comfortably under it, so the dialer
 * backs off fast and speeds up slowly.
 */
export declare function computeCallsPerAgent(counters: RunCounters, settings: PacingSettings, previousAdjustment?: number): {
    callsPerAgent: number;
    adjustment: number;
    connectRateUsed: number;
};
export interface LinesInput {
    mode: DialMode;
    idleAgents: number;
    /** Agents not idle now but forecast to be free by the time a call placed
     *  now would need one: wrap-up ending, or a call at its expected length.
     *  Only a predictive campaign dials for these. */
    soonFreeAgents?: number;
    /** Agents who are logged in and not on break, idle or not. */
    activeAgents?: number;
    /** Calls placed that have not yet reached an agent (dialing, ringing, answered, being offered). */
    outstandingUnbridged: number;
    /** Every campaign call currently up, including ones talking to an agent. */
    linesInUse: number;
    leadsAvailable: number;
    callsPerAgent: number;
    settings: PacingSettings;
}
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
export declare function reserveAgentsEnabled(mode: string, dialerSetting: any): boolean;
/**
 * May a call only be placed once somebody is actually held for it?
 *
 * Progressive places one call per free agent, so holding first costs nothing
 * and closes the race entirely. Predictive dials ahead of its agents on
 * purpose - by design there are fewer free people than calls - so the same
 * rule there would stop it dialling at all. On predictive the hold is best
 * effort: take one when somebody is free, dial anyway when nobody is.
 */
export declare function reserveAgentsRequired(mode: string, dialerSetting: any): boolean;
/** How many new calls to place right now. */
/** Is this predictive campaign big enough to dial ahead at all? */
export declare function predictiveFloorReached(mode: DialMode, activeAgents: number | undefined, settings: PacingSettings): boolean;
export declare function computeLinesToOpen(input: LinesInput): number;
export type HealthState = "running" | "waiting_for_agents" | "waiting_for_contacts" | "outside_hours" | "line_limit" | "predictive_floor" | "agent_driven" | "paused" | "stopping" | "completed" | "not_started";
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
    /** Predictive only: true when the campaign is pacing 1:1 for want of agents. */
    belowPredictiveFloor?: boolean;
    minAgentsForPredictive?: number;
}
/** One word for the supervisor: what is holding the campaign back right now. */
export declare function classifyHealth(input: HealthInput): {
    state: HealthState;
    reason: string;
};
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
export declare function operatingWindow(campaign: any, nowUtc?: Date): OperatingWindow;
export type CallOutcome = "ANSWERED" | "ABANDONED" | "MACHINE" | "NO_ANSWER" | "BUSY" | "FAILED" | "CANCEL";
/** Work out what happened to a campaign call from the switch's own record of it. */
export declare function classifyOutcome(call: {
    bridgedAt?: number | null;
    answeredAt?: number | null;
    hangupCause?: string | null;
    cancelledByEngine?: boolean;
    amdResult?: string | null;
}): CallOutcome;
