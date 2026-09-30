/**
 * The live picture of one running campaign, kept in memory by the engine.
 *
 * It is fed two things: the dials the engine places, and the switch's own
 * call events (ringing, answered, bridged to an agent, ended) which the event
 * manager publishes on NATS with the campaign id stamped on each. From those
 * it keeps every call's current state, the run counters the pacing rules
 * need, and a short feed of what just happened for the supervisor's screen.
 */
import { CallOutcome, RunCounters } from "./pacing";
export type LiveCallStatus = "dialing" | "ringing" | "answered" | "offering" | "talking" | "ended";
export interface LiveCall {
    /** How the engine finds this call again: its SIP call id (chosen by the engine) or the lead id. */
    key: string;
    origin: "engine" | "agent";
    callUuid: string | null;
    sipCallId: string | null;
    campaignNumberId: string | null;
    contactId: string | null;
    contactName: string;
    phone: string;
    callerId: string;
    status: LiveCallStatus;
    agentExtension: string | null;
    agentName: string | null;
    dialedAt: number;
    ringingAt: number | null;
    answeredAt: number | null;
    bridgedAt: number | null;
    endedAt: number | null;
    hangupCause: string | null;
    talkSec: number;
    /** The seconds the customer's own leg was up. On a call no agent ever
     *  took, those are the seconds they spent listening to the hold music:
     *  they are the call's length, never talk time with an agent. */
    customerAudioSec?: number;
    /** The agent being rung, the one who answered, the one who wrapped it up. */
    offeredTo?: string | null;
    offeredToName?: string | null;
    answeredBy?: string | null;
    wrappedBy?: string | null;
    outcome: CallOutcome | null;
    /** HUMAN | MACHINE | UNSURE from campaign-amd.lua, when detection ran. */
    amdResult?: string | null;
    /** Which try this is for the lead, out of how many the campaign allows. */
    attempt?: number | null;
    maxAttempts?: number | null;
    /** The agent held for this call before it was placed: their queue login,
     *  their name, the id the hold was taken under (the engine's own SIP id,
     *  which never changes even when the switch renames the call), and when
     *  the hold lapses on its own. */
    reservedAgent?: string | null;
    reservedAgentName?: string | null;
    reservedCallId?: string | null;
    reservedUntil?: number | null;
    reservationReleased?: boolean;
    complianceAbandoned: boolean;
    cancelledByEngine?: boolean;
    /** Set once the outcome has been written back to the lead, so it is only done once. */
    writtenBack: boolean;
}
/** Where a call is right now, for the live board. Only steps the system can
 *  really tell apart. */
export type LiveCallState = "dialling" | "ringing" | "answered" | "offering" | "connected" | "completed" | "abandoned" | "machine" | "busy" | "no_answer" | "failed" | "skipped";
export interface LiveEvent {
    ts: number;
    kind: "dial" | "ring" | "answer" | "offer" | "bridge" | "end" | "abandon" | "engine" | "skip";
    text: string;
    callId?: string | null;
    sipCallId?: string | null;
    callUuid?: string | null;
    campaignNumberId?: string | null;
    state?: LiveCallState;
    agentExtension?: string;
    agentName?: string;
    attempt?: number | null;
    maxAttempts?: number | null;
    contactName?: string;
    phone?: string;
    outcome?: string;
    detail?: string;
}
export interface AgentRow {
    name: string;
    extension: string;
    userUuid: string | null;
    status: string;
    state: string;
    duty: "idle" | "on_call" | "wrap_up" | "offline" | "break";
    since: number | null;
    /** The queue login (`1000@domain`), which is what a hold is keyed by and
     *  what the queue picker calls this person. */
    login?: string;
    /** Held for a call that has been placed and not yet taken. The duty stays
     *  what it is - the person really is available - but nothing may dial for
     *  them again while this is true. */
    reserved?: boolean;
    reservedForCampaign?: string | null;
    reservedCallId?: string | null;
    reservedUntil?: number | null;
    /** Seconds until this agent is expected to be free; null when unknown or idle. */
    freeInSec?: number | null;
    callPhone: string | null;
    callContact: string | null;
}
export interface LeadCounts {
    total: number;
    due: number;
    future: number;
    inProgress: number;
    completed: number;
    exhausted: number;
    callbacks: number;
    dnc: number;
    other: number;
}
export declare const UNBRIDGED: LiveCallStatus[];
/** How long a placed call may sit with no word from the switch before it is given up on. */
export declare const DIAL_SILENCE_MS: number;
/** A leg that rang, then went quiet with no word of how it ended, is given up as a no-answer. */
export declare const RING_SILENCE_MS: number;
/** How long an ended call stays on the board so the supervisor sees it finish.
 *  20 s was shorter than the page's own refresh, so a row could vanish before
 *  its conclusion was ever drawn; 90 s always outlives a refresh. */
export declare const ENDED_RETENTION_MS: number;
/** ... and never more than this many finished calls, however busy the run. */
export declare const ENDED_ROW_LIMIT = 60;
/** The call's own word for where it is right now. */
export declare const callState: (call: LiveCall) => LiveCallState;
export declare class CampaignLiveState {
    readonly campaignId: string;
    campaign: any;
    counters: RunCounters;
    adjustment: number;
    callsPerAgent: number;
    avgAnswerSec: number;
    avgHandleSec: number;
    private answerSamples;
    private handleSamples;
    soonFreeAgents: number;
    belowPredictiveFloor: boolean;
    observeAnswerLatency(seconds: number): void;
    observeHandleTime(seconds: number): void;
    linesOpenedLastTick: number;
    startedAt: number;
    lastTickAt: number;
    lastPushAt: number;
    dirty: boolean;
    health: {
        state: string;
        reason: string;
    };
    window: {
        open: boolean;
        reason: string;
        timezone: string;
    };
    agents: AgentRow[];
    /** When this campaign last looked for holds with no call behind them. */
    reservationSweptAt: number;
    /** Carrier back-off: no new dial until this time after the carrier refused a call. */
    carrierBackoffUntil: number;
    carrierBackoffCause: string;
    carrierBackoffLogged: boolean;
    leads: LeadCounts;
    leadsRefreshedAt: number;
    /** When the counters were last read from the 30-day call log. */
    countersSeededAt: number;
    queueKey: string | null;
    notes: string[];
    private readonly calls;
    private readonly events;
    constructor(campaign: any);
    addDial(input: {
        sipCallId: string;
        campaignNumberId: string;
        contactId: string | null;
        contactName: string;
        phone: string;
        callerId: string;
        attempt?: number | null;
        maxAttempts?: number | null;
        reservedAgent?: string | null;
        reservedAgentName?: string | null;
        reservedCallId?: string | null;
        reservedUntil?: number | null;
    }): LiveCall;
    /** Find the call an event belongs to. Engine calls match on the SIP id the engine chose. */
    matchCall(payload: any): LiveCall | undefined;
    /**
     * Apply one switch event. Returns the call if this event ended it, so the
     * engine can write the outcome back to the lead.
     */
    applyEvent(type: string, payload: any, complianceSeconds: number): LiveCall | null;
    endCall(call: LiveCall, hangupCause: string, talkSec: number): LiveCall;
    /** Calls the switch never reported on after a dial are given up as failed. */
    expireSilentDials(now?: number): LiveCall[];
    /** Drop finished calls after they have been on the board a little while. */
    pruneEnded(now?: number): void;
    /**
     * One line of the live feed for a call the board holds, carrying the id
     * every event of that call shares (the engine's own sip id) and the state
     * the call has just entered, so the page can group a call's events into
     * one row and draw it moving.
     */
    recordCall(kind: LiveEvent["kind"], call: LiveCall, text: string, meta?: Partial<LiveEvent>): void;
    record(kind: LiveEvent["kind"], text: string, meta?: Partial<LiveEvent>): void;
    liveCalls(): LiveCall[];
    outstandingUnbridged(): number;
    /**
     * Engine calls in flight that somebody is already being held for.
     *
     * Pacing subtracts a call in flight from the lines it may open. When an
     * agent is held for that call the hold ALREADY keeps them out of the idle
     * count, so subtracting the call as well would take the same call off the
     * pace twice and the campaign would quietly under-dial. This is what
     * pacing takes back off `outstandingUnbridged()`.
     */
    reservedOutstanding(heldCallIds: Set<string> | null | undefined): number;
    linesInUse(): number;
    busyAgentExtensions(): Set<string>;
    snapshot(): any;
}
