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
    outcome: CallOutcome | null;
    /** HUMAN | MACHINE | UNSURE from campaign-amd.lua, when detection ran. */
    amdResult?: string | null;
    /** Which try this is for the lead, out of how many the campaign allows. */
    attempt?: number | null;
    maxAttempts?: number | null;
    complianceAbandoned: boolean;
    cancelledByEngine?: boolean;
    /** Set once the outcome has been written back to the lead, so it is only done once. */
    writtenBack: boolean;
}
export interface LiveEvent {
    ts: number;
    kind: "dial" | "ring" | "answer" | "offer" | "bridge" | "end" | "abandon" | "engine" | "skip";
    text: string;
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
/** How long an ended call stays on the board so the supervisor sees it finish. */
export declare const ENDED_RETENTION_MS: number;
export declare class CampaignLiveState {
    readonly campaignId: string;
    campaign: any;
    counters: RunCounters;
    adjustment: number;
    callsPerAgent: number;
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
    record(kind: LiveEvent["kind"], text: string, meta?: Partial<LiveEvent>): void;
    liveCalls(): LiveCall[];
    outstandingUnbridged(): number;
    linesInUse(): number;
    busyAgentExtensions(): Set<string>;
    snapshot(): any;
}
