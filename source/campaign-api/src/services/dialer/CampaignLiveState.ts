/**
 * The live picture of one running campaign, kept in memory by the engine.
 *
 * It is fed two things: the dials the engine places, and the switch's own
 * call events (ringing, answered, bridged to an agent, ended) which the event
 * manager publishes on NATS with the campaign id stamped on each. From those
 * it keeps every call's current state, the run counters the pacing rules
 * need, and a short feed of what just happened for the supervisor's screen.
 */
import {
    CallOutcome,
    classifyOutcome,
    computeRates,
    emptyCounters,
    INITIAL_ADJUSTMENT,
    RunCounters,
} from "./pacing";

export type LiveCallStatus =
    | "dialing"
    | "ringing"
    | "answered"
    | "offering"
    | "talking"
    | "ended";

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
    /* Filled for anything that concerns one contact, so the board can show a
       dial log row: who, which number, how it ended, and a word of detail
       ("attempt 2/3", "bridged to Sushil", "on the do-not-call list"). */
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

export const UNBRIDGED: LiveCallStatus[] = ["dialing", "ringing", "answered", "offering"];
const EVENT_LIMIT = 40;
/** How long a placed call may sit with no word from the switch before it is given up on. */
export const DIAL_SILENCE_MS = 75 * 1000;
/** A leg that rang, then went quiet with no word of how it ended, is given up as a no-answer. */
export const RING_SILENCE_MS = 150 * 1000;
/** How long an ended call stays on the board so the supervisor sees it finish. */
export const ENDED_RETENTION_MS = 20 * 1000;

const upper = (value: unknown) => String(value ?? "").trim().toUpperCase();
const clean = (value: unknown) => String(value ?? "").trim();

export class CampaignLiveState {
    public readonly campaignId: string;
    public campaign: any;
    public counters: RunCounters = emptyCounters();
    public adjustment = INITIAL_ADJUSTMENT;
    public callsPerAgent = 1;
    public linesOpenedLastTick = 0;
    public startedAt = Date.now();
    public lastTickAt = 0;
    public lastPushAt = 0;
    public dirty = true;
    public health: { state: string; reason: string } = { state: "not_started", reason: "" };
    public window: { open: boolean; reason: string; timezone: string } = { open: true, reason: "", timezone: "UTC" };
    public agents: AgentRow[] = [];
    public leads: LeadCounts = { total: 0, due: 0, future: 0, inProgress: 0, completed: 0, exhausted: 0, callbacks: 0, dnc: 0, other: 0 };
    public leadsRefreshedAt = 0;
    /** When the counters were last read from the 30-day call log. */
    public countersSeededAt = 0;
    public queueKey: string | null = null;
    public notes: string[] = [];
    private readonly calls = new Map<string, LiveCall>();
    private readonly events: LiveEvent[] = [];

    constructor(campaign: any) {
        this.campaignId = String(campaign?._id);
        this.campaign = campaign;
    }

    /* ── feeding it ─────────────────────────────────────────────────────── */

    public addDial(input: {
        sipCallId: string;
        campaignNumberId: string;
        contactId: string | null;
        contactName: string;
        phone: string;
        callerId: string;
        attempt?: number | null;
        maxAttempts?: number | null;
    }): LiveCall {
        const call: LiveCall = {
            key: input.sipCallId,
            origin: "engine",
            callUuid: null,
            sipCallId: input.sipCallId,
            campaignNumberId: input.campaignNumberId,
            contactId: input.contactId,
            contactName: input.contactName,
            phone: input.phone,
            callerId: input.callerId,
            status: "dialing",
            agentExtension: null,
            agentName: null,
            dialedAt: Date.now(),
            ringingAt: null,
            answeredAt: null,
            bridgedAt: null,
            endedAt: null,
            hangupCause: null,
            talkSec: 0,
            outcome: null,
            attempt: input.attempt ?? null,
            maxAttempts: input.maxAttempts ?? null,
            complianceAbandoned: false,
            writtenBack: false,
        };
        this.calls.set(call.key, call);
        this.counters.dialed += 1;
        this.record("dial", `Dialling ${input.contactName || input.phone} (${input.phone})`);
        return call;
    }

    /** Find the call an event belongs to. Engine calls match on the SIP id the engine chose. */
    public matchCall(payload: any): LiveCall | undefined {
        const sipCallId = clean(payload?.sip_call_id);
        if (sipCallId && this.calls.has(sipCallId)) return this.calls.get(sipCallId);
        const callUuid = clean(payload?.call_uuid);
        const numberId = clean(payload?.campaign_number_uuid);
        for (const call of this.calls.values()) {
            if (callUuid && (call.callUuid === callUuid || call.key === callUuid)) return call;
        }
        if (numberId) {
            for (const call of this.calls.values()) {
                if (call.campaignNumberId === numberId && call.status !== "ended") return call;
            }
        }
        return undefined;
    }

    /**
     * Apply one switch event. Returns the call if this event ended it, so the
     * engine can write the outcome back to the lead.
     */
    public applyEvent(type: string, payload: any, complianceSeconds: number): LiveCall | null {
        let call = this.matchCall(payload);
        const now = Date.now();
        const eventType = clean(type);

        if (!call) {
            // A campaign call the engine did not place: an agent's own preview
            // dial. Shown on the board, never written back from here.
            if (eventType === "call-end") return null;
            const callUuid = clean(payload?.call_uuid);
            if (!callUuid) return null;
            call = {
                key: callUuid,
                origin: "agent",
                callUuid,
                sipCallId: clean(payload?.sip_call_id) || null,
                campaignNumberId: clean(payload?.campaign_number_uuid) || null,
                contactId: clean(payload?.contact_uuid) || null,
                contactName: decodeURIComponent(clean(payload?.contact_name)),
                // A customer calling in: the number that matters is theirs, not
                // the line they dialled. An agent's own preview dial is the
                // other way round.
                phone: ["inbound", "queue"].includes(clean(payload?.direction) || clean(payload?.call_type))
                    ? clean(payload?.caller_number) || clean(payload?.called_number)
                    : clean(payload?.called_number) || clean(payload?.caller_number),
                callerId: clean(payload?.caller_number),
                status: "dialing",
                agentExtension: clean(payload?.agent_extension) || null,
                agentName: clean(payload?.agent_name) || null,
                dialedAt: now,
                ringingAt: null,
                answeredAt: null,
                bridgedAt: null,
                endedAt: null,
                hangupCause: null,
                talkSec: 0,
                outcome: null,
                complianceAbandoned: false,
                writtenBack: true,
            };
            this.calls.set(call.key, call);
        }

        if (!call.callUuid && clean(payload?.call_uuid)) call.callUuid = clean(payload?.call_uuid);
        if (!call.sipCallId && clean(payload?.sip_call_id)) call.sipCallId = clean(payload?.sip_call_id);

        switch (eventType) {
            case "call-start":
            case "call-ringing":
                if (call.status === "dialing") {
                    call.status = "ringing";
                    call.ringingAt = call.ringingAt || now;
                    this.record("ring", `Ringing ${call.contactName || call.phone}`);
                }
                break;
            case "call-answered":
            case "call-waiting":
                if (UNBRIDGED.includes(call.status) && call.status !== "offering") {
                    if (!call.answeredAt) {
                        call.answeredAt = now;
                        this.counters.answeredLive += 1;
                        this.record("answer", `${call.contactName || call.phone} answered, waiting for an agent`);
                    }
                    call.status = "answered";
                }
                break;
            case "member-offered":
                if (call.status !== "talking" && call.status !== "ended") {
                    if (!call.answeredAt) {
                        call.answeredAt = now;
                        this.counters.answeredLive += 1;
                    }
                    call.status = "offering";
                    call.agentExtension = clean(payload?.agent_extension) || call.agentExtension;
                    call.agentName = clean(payload?.agent_name) || call.agentName;
                    this.record("offer", `Offering ${call.contactName || call.phone} to ${call.agentName || call.agentExtension || "an agent"}`);
                }
                break;
            case "bridge-failed":
                if (call.status === "offering") {
                    call.status = "answered";
                    this.record("offer", `${call.agentName || call.agentExtension || "Agent"} did not pick up ${call.contactName || call.phone}`);
                }
                break;
            case "call-bridge":
            case "queue-call-bridge":
                if (call.status !== "ended") {
                    if (!call.answeredAt) {
                        call.answeredAt = now;
                        this.counters.answeredLive += 1;
                    }
                    if (!call.bridgedAt) {
                        call.bridgedAt = now;
                        this.counters.bridged += 1;
                        const waited = (call.bridgedAt - call.answeredAt) / 1000;
                        if (waited > complianceSeconds) {
                            call.complianceAbandoned = true;
                            this.counters.complianceAbandoned += 1;
                        }
                    }
                    call.status = "talking";
                    call.agentExtension =
                        clean(payload?.answered_by) || clean(payload?.agent_extension) || call.agentExtension;
                    call.agentName = clean(payload?.agent_name) || call.agentName;
                    this.record("bridge", `${call.contactName || call.phone} talking to ${call.agentName || call.agentExtension || "an agent"}`, {
                        contactName: call.contactName, phone: call.phone, outcome: "CONNECTED",
                        detail: `bridged to ${call.agentName || call.agentExtension || "an agent"}`,
                    });
                }
                break;
            case "call-end":
                if (call.status === "ended") return null;
                if (payload?.amd_result) call.amdResult = clean(payload.amd_result);
                if (payload?.amd_message === "left" || payload?.amd_message === true) call.hangupCause = "VOICEMAIL_LEFT";
                return this.endCall(call, clean(payload?.hangup_cause) || "NORMAL_CLEARING", Number(payload?.talk_time_sec) || 0);
            default:
                break;
        }
        this.dirty = true;
        return null;
    }

    public endCall(call: LiveCall, hangupCause: string, talkSec: number): LiveCall {
        const now = Date.now();
        call.status = "ended";
        call.endedAt = now;
        call.hangupCause = hangupCause;
        call.talkSec = talkSec || (call.bridgedAt ? Math.round((now - call.bridgedAt) / 1000) : 0);
        call.outcome = classifyOutcome(call);
        const who = call.contactName || call.phone;
        const attempt = call.attempt && call.maxAttempts ? `attempt ${call.attempt}/${call.maxAttempts}` : call.attempt ? `attempt ${call.attempt}` : "";
        const meta = (outcome: string, detail: string) => ({ contactName: call.contactName, phone: call.phone, outcome, detail });
        switch (call.outcome) {
            case "ABANDONED":
                this.counters.abandoned += 1;
                this.record("abandon", `${who} hung up before an agent was free`, meta("ABANDONED", "answered, no agent was free in time"));
                break;
            case "MACHINE":
                this.counters.machine += 1;
                // It was counted as a live answer when the leg picked up; a
                // machine is not one, and must not shrink the abandon rate.
                if (call.answeredAt && this.counters.answeredLive > 0) this.counters.answeredLive -= 1;
                this.record("end", `${who}: answering machine${call.hangupCause === "VOICEMAIL_LEFT" ? ", message left" : ", hung up"}`,
                    meta("MACHINE", call.hangupCause === "VOICEMAIL_LEFT" ? "message left" : "no message left"));
                break;
            case "NO_ANSWER":
                this.counters.noAnswer += 1;
                this.record("end", `No answer from ${who}`, meta("NO_ANSWER", attempt));
                break;
            case "BUSY":
                this.counters.busy += 1;
                this.record("end", `${who} was busy`, meta("BUSY", attempt));
                break;
            case "FAILED":
            case "CANCEL":
                this.counters.failed += 1;
                this.record("end", `Call to ${call.phone} failed (${hangupCause})`, meta(call.outcome, `${hangupCause}${attempt ? " · " + attempt : ""}`));
                break;
            default:
                this.record("end", `Finished with ${who} after ${call.talkSec}s`,
                    meta("CONNECTED", `${call.agentName || call.agentExtension ? "with " + (call.agentName || call.agentExtension) + " · " : ""}${Math.floor(call.talkSec / 60)}:${String(call.talkSec % 60).padStart(2, "0")} talk`));
        }
        this.dirty = true;
        return call;
    }

    /** Calls the switch never reported on after a dial are given up as failed. */
    public expireSilentDials(now: number = Date.now()): LiveCall[] {
        const expired: LiveCall[] = [];
        for (const call of this.calls.values()) {
            if (call.origin !== "engine") continue;
            if (call.status === "dialing" && now - call.dialedAt > DIAL_SILENCE_MS) {
                expired.push(this.endCall(call, "NO_ROUTE_DESTINATION", 0));
            } else if (call.status === "ringing" && now - (call.ringingAt || call.dialedAt) > RING_SILENCE_MS) {
                // The switch gave up on the ring (NO_ANSWER) but the end event never
                // arrived; without this the lead stayed IN_PROCESS for good.
                expired.push(this.endCall(call, "NO_ANSWER", 0));
            }
        }
        return expired;
    }

    /** Drop finished calls after they have been on the board a little while. */
    public pruneEnded(now: number = Date.now()): void {
        for (const [key, call] of this.calls) {
            if (call.status === "ended" && call.endedAt && now - call.endedAt > ENDED_RETENTION_MS && call.writtenBack) {
                this.calls.delete(key);
                this.dirty = true;
            }
        }
    }

    public record(kind: LiveEvent["kind"], text: string, meta?: Partial<LiveEvent>): void {
        this.events.push({ ts: Date.now(), kind, text, ...(meta || {}) });
        if (this.events.length > EVENT_LIMIT) this.events.splice(0, this.events.length - EVENT_LIMIT);
        this.dirty = true;
    }

    /* ── reading it ─────────────────────────────────────────────────────── */

    public liveCalls(): LiveCall[] {
        return Array.from(this.calls.values());
    }

    public outstandingUnbridged(): number {
        let count = 0;
        for (const call of this.calls.values()) {
            if (call.origin === "engine" && UNBRIDGED.includes(call.status)) count += 1;
        }
        return count;
    }

    public linesInUse(): number {
        let count = 0;
        for (const call of this.calls.values()) {
            if (call.origin === "engine" && call.status !== "ended") count += 1;
        }
        return count;
    }

    public busyAgentExtensions(): Set<string> {
        const set = new Set<string>();
        for (const call of this.calls.values()) {
            if (call.status !== "ended" && call.agentExtension) set.add(call.agentExtension);
        }
        return set;
    }

    public snapshot(): any {
        const rates = computeRates(this.counters);
        const calls = this.liveCalls().sort((a, b) => a.dialedAt - b.dialedAt);
        const count = (status: LiveCallStatus) => calls.filter((call) => call.status === status).length;
        const agentsBy = (duty: AgentRow["duty"]) => this.agents.filter((agent) => agent.duty === duty).length;
        const workable = this.leads.due + this.leads.future + this.leads.inProgress + this.leads.callbacks;
        const done = this.leads.total - workable - this.leads.dnc;
        const progressPct = this.leads.total > 0 ? Math.round((Math.max(0, done) / this.leads.total) * 100) : 0;
        return {
            campaignId: this.campaignId,
            name: this.campaign?.name || "",
            dialMethod: upper(this.campaign?.dialMethod),
            status: upper(this.campaign?.campaignStatus),
            health: this.health,
            window: this.window,
            startedAt: this.startedAt,
            updatedAt: Date.now(),
            agents: {
                total: this.agents.length,
                idle: agentsBy("idle"),
                onCall: agentsBy("on_call"),
                wrapUp: agentsBy("wrap_up"),
                onBreak: agentsBy("break"),
                offline: agentsBy("offline"),
                rows: this.agents,
            },
            calls: {
                dialing: count("dialing"),
                ringing: count("ringing"),
                waiting: count("answered") + count("offering"),
                talking: count("talking"),
                outstanding: this.outstandingUnbridged(),
                linesInUse: this.linesInUse(),
                rows: calls,
            },
            run: {
                ...this.counters,
                connectRate: rates.connectRate,
                abandonRate: rates.abandonRate,
                complianceAbandonRate: rates.complianceAbandonRate,
                callsPerAgent: this.callsPerAgent,
                linesOpenedLastTick: this.linesOpenedLastTick,
            },
            leads: { ...this.leads, pending: workable, progressPct },
            events: this.events.slice().reverse(),
            notes: this.notes,
        };
    }
}
