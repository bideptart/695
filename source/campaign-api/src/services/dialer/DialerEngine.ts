/**
 * The outbound dialer engine.
 *
 * One ticker, in this process, that owns every running CALL campaign:
 *
 *   - decides how many calls to place (pacing.ts) from the number of idle
 *     agents in the campaign's queue and the leads that are due,
 *   - places them through the event manager (the existing NATS contract
 *     "campaign-system-events-response" -> originate on the switch),
 *   - listens to the switch's call events to keep a live board per campaign
 *     (CampaignLiveState.ts) and to write each call's outcome back to its lead
 *     through the same write-back the CDR webhook uses,
 *   - pushes the live board to every browser in the tenant every few seconds
 *     on the socket event "campaign-live-stats".
 *
 * Preview campaigns are agent-driven: the engine only keeps their board and
 * housekeeping. Progressive and predictive campaigns are dialled from here.
 *
 * Why here and not the browser: the old flow asked for one lead per agent tab
 * every 30 seconds, so pacing depended on a tab staying open, nothing could
 * over-dial, and nothing measured abandons. A server loop sees every agent and
 * every call at once.
 *
 * Environment:
 *   DIALER_ENGINE_ENABLED=false  keeps the old browser-driven behaviour.
 *   DIALER_DRY_RUN=true          runs everything except the originate itself
 *                                (logs "would dial"), for safe soak tests.
 *   DIALER_TICK_MS               tick interval, default 2000.
 */
import { randomUUID } from "crypto";
import mongoose from "mongoose";
import DatabaseManager from "@/config/DatabaseManager";
import CommonHelper from "@/helpers/CommonHelper";
import { NatsController } from "@/nats/NatsController";
import { CampaignRepository } from "@/repositories/CampaignRepository";
import { AgentRow, CampaignLiveState, LeadCounts, LiveCall } from "./CampaignLiveState";
import {
    classifyHealth,
    computeCallsPerAgent,
    computeLinesToOpen,
    DialMode,
    emptyCounters,
    operatingWindow,
    settingsFromDialerSetting,
} from "./pacing";
import { leadWindow } from "./areaCodeTimezone";

const AVAILABLE_STATUSES = new Set(["available", "available (on demand)", "available on demand"]);
const ON_CALL_STATES = new Set(["in a queue call", "receiving", "busy", "on a call", "on-a-call"]);
const BREAK_STATUSES = new Set(["on break", "break", "do not disturb", "dnd"]);
const LOGGED_OUT = new Set(["logged out", "logged-out", "offline"]);

const LEAD_REFRESH_MS = 5000;
const PUSH_EVERY_MS = 5000;
/** The abandon rate is judged per campaign over 30 days. */
const ROLLING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** How often the counters are re-read from the call log. */
const COUNTER_RESEED_MS = 15 * 60 * 1000;
const STALE_IN_PROCESS_MS = 10 * 60 * 1000;
const FINISHED_RETENTION_MS = 60 * 1000;

const lower = (value: unknown) => String(value ?? "").trim().toLowerCase();
const clean = (value: unknown) => String(value ?? "").trim();

export class DialerEngine {
    private static states = new Map<string, CampaignLiveState>();
    private static timer: NodeJS.Timeout | null = null;
    private static ticking = false;
    private static wakeRequested = false;
    private static started = false;

    public static get enabled(): boolean {
        return lower(process.env.DIALER_ENGINE_ENABLED) !== "false";
    }

    public static get dryRun(): boolean {
        return lower(process.env.DIALER_DRY_RUN) === "true";
    }

    /* ── lifecycle ───────────────────────────────────────────────────────── */

    public static async start(): Promise<void> {
        if (this.started) return;
        if (!this.enabled) {
            console.log("[dialer] engine disabled by DIALER_ENGINE_ENABLED=false; browser-driven dialing stays in force");
            return;
        }
        this.started = true;
        const tickMs = Math.max(1000, Number(process.env.DIALER_TICK_MS) || 2000);
        await NatsController.subscribe("callcenter.>", (subject, payload) => this.onSwitchEvent(subject, payload));
        /* Warm the main connection and give the process a few seconds before
           the first tick: at start-up the app is still swapping its database
           client, and a tick that ran through the old one logged
           "Operation interrupted because client was closed" on every restart. */
        try {
            await DatabaseManager.getInstance().getMainDB();
        } catch (error: any) {
            console.warn("[dialer] main DB not ready at start:", error?.message || error);
        }
        const graceMs = Math.max(0, Number(process.env.DIALER_START_GRACE_MS) || 5000);
        setTimeout(() => {
            if (!this.started) return;
            this.timer = setInterval(() => void this.tick(), tickMs);
        }, graceMs);
        console.log(`[dialer] engine started (tick ${tickMs} ms, first tick in ${graceMs} ms${this.dryRun ? ", DRY RUN" : ""})`);
    }

    public static stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.started = false;
    }

    /** Ask for an immediate tick (after a start/pause/edit) instead of waiting for the next one. */
    public static wake(): void {
        this.wakeRequested = true;
        setImmediate(() => void this.tick());
    }

    /* ── reading the board ───────────────────────────────────────────────── */

    public static snapshot(campaignId: string): any | null {
        const state = this.states.get(String(campaignId));
        return state ? state.snapshot() : null;
    }

    public static snapshotsForCompany(companyUuid: string): any[] {
        const out: any[] = [];
        for (const state of this.states.values()) {
            if (String(state.campaign?.company_uuid) === String(companyUuid)) out.push(state.snapshot());
        }
        return out;
    }

    /* ── the tick ────────────────────────────────────────────────────────── */

    private static async tick(): Promise<void> {
        if (this.ticking) return;
        this.ticking = true;
        this.wakeRequested = false;
        try {
            const mainDB = await DatabaseManager.getInstance().getMainDB();
            const campaignModel = mainDB.models.campaign;
            const running: any[] = await campaignModel.find({
                campaignType: "CALL",
                campaignStatus: { $in: ["PROCESSING", "PAUSE"] },
            })
                .select({
                    name: 1, domain: 1, company_uuid: 1, siteId: 1, campaignStatus: 1, dialMethod: 1,
                    dialerSetting: 1, settings: 1, timezone: 1, startDate: 1, endDate: 1, callerId: 1,
                    queue: 1, queue_extension: 1, queue_uuid: 1, members: 1, rotateCallerId: 1,
                })
                .lean();

            const seen = new Set<string>();
            for (const campaign of running) {
                const id = String(campaign._id);
                const isProcessing = clean(campaign.campaignStatus).toUpperCase() === "PROCESSING";
                // Paused campaigns stay on the board only while they still have calls up.
                if (!isProcessing && !this.states.has(id)) continue;
                seen.add(id);
                let state = this.states.get(id);
                if (!state) {
                    state = new CampaignLiveState(campaign);
                    this.states.set(id, state);
                    state.record("engine", `Campaign started (${clean(campaign.dialMethod)})`);
                }
                state.campaign = campaign;
                if (Date.now() - state.countersSeededAt > COUNTER_RESEED_MS) {
                    try {
                        await this.seedCountersFromHistory(state);
                    } catch (error: any) {
                        console.error(`[dialer] campaign ${id} could not read its 30-day history:`, error?.message || error);
                        state.countersSeededAt = Date.now();
                    }
                }
                try {
                    await this.runCampaign(state);
                } catch (error: any) {
                    console.error(`[dialer] campaign ${id} tick failed:`, error?.message || error);
                    state.notes = [`Engine error: ${error?.message || error}`];
                }
            }

            // Campaigns that finished or were removed: keep the last board a minute, then forget it.
            for (const [id, state] of this.states) {
                if (seen.has(id)) continue;
                if (!state.leadsRefreshedAt || Date.now() - state.lastTickAt > FINISHED_RETENTION_MS) {
                    this.states.delete(id);
                    continue;
                }
                if (state.health.state !== "completed" && state.health.state !== "paused") {
                    state.health = { state: "completed", reason: "Campaign is no longer running." };
                    state.record("engine", "Campaign stopped");
                    this.push(state, true);
                }
            }
        } catch (error: any) {
            console.error("[dialer] tick failed:", error?.message || error);
        } finally {
            this.ticking = false;
        }
    }

    private static async runCampaign(state: CampaignLiveState): Promise<void> {
        const campaign = state.campaign;
        const now = Date.now();
        state.lastTickAt = now;
        const mode = clean(campaign.dialMethod).toUpperCase() as DialMode;
        const isProcessing = clean(campaign.campaignStatus).toUpperCase() === "PROCESSING";
        const settings = settingsFromDialerSetting(campaign.dialerSetting);

        // Calls the switch went quiet on are given up, and their leads put back.
        for (const call of state.expireSilentDials(now)) {
            await this.writeBack(state, call);
        }
        state.pruneEnded(now);

        state.window = operatingWindow(campaign, new Date(now));

        if (now - state.leadsRefreshedAt > LEAD_REFRESH_MS) {
            state.leads = await this.countLeads(campaign);
            state.leadsRefreshedAt = now;
            await this.recoverStaleLeads(campaign);
        }

        state.agents = await this.loadAgents(state);
        const idleAgents = state.agents.filter((agent) => agent.duty === "idle").length;

        const serverDials = mode === "PROGRESSIVE" || mode === "PREDICTIVE";
        let opened = 0;

        if (serverDials && isProcessing && state.window.open) {
            const pacing = computeCallsPerAgent(state.counters, settings, state.adjustment);
            state.adjustment = pacing.adjustment;
            state.callsPerAgent = mode === "PREDICTIVE" ? pacing.callsPerAgent : 1;

            const toOpen = computeLinesToOpen({
                mode,
                idleAgents,
                outstandingUnbridged: state.outstandingUnbridged(),
                linesInUse: state.linesInUse(),
                leadsAvailable: state.leads.due + state.leads.callbacks,
                callsPerAgent: state.callsPerAgent,
                settings,
            });

            if (toOpen > 0) {
                const leads = await this.claimLeads(campaign, toOpen, state);
                for (const lead of leads) {
                    await this.originate(state, lead);
                    opened += 1;
                }
                if (leads.length) {
                    state.leads.due = Math.max(0, state.leads.due - leads.length);
                    state.leads.inProgress += leads.length;
                }
            }
        }
        state.linesOpenedLastTick = opened;

        state.health = classifyHealth({
            campaignStatus: campaign.campaignStatus,
            mode,
            windowOpen: state.window.open,
            idleAgents,
            totalAgents: state.agents.filter((agent) => agent.duty !== "offline").length,
            leadsAvailable: state.leads.due + state.leads.callbacks,
            linesInUse: state.linesInUse(),
            maxLines: settings.maxLines,
            outstanding: state.linesInUse(),
        });

        // Nothing left to work and nothing in flight: the campaign is finished.
        if (
            isProcessing &&
            serverDials &&
            state.leads.total > 0 &&
            state.leads.due + state.leads.future + state.leads.inProgress + state.leads.callbacks === 0 &&
            state.linesInUse() === 0 &&
            state.leadsRefreshedAt === now
        ) {
            await this.completeCampaign(state);
        }

        this.push(state, false);
    }

    /* ── agents ──────────────────────────────────────────────────────────── */

    /**
     * Who in this campaign's queue is free right now.
     *
     * The duty rule is the same one the queue's own agent service applies when
     * it picks who to ring, so the dialer and the queue agree on "idle":
     * status Available, not in a call state, past their wrap-up, and with a
     * live browser session so a crashed tab cannot leave a ghost "Available".
     */
    private static async loadAgents(state: CampaignLiveState): Promise<AgentRow[]> {
        const mainDB = await DatabaseManager.getInstance().getMainDB();
        const queueModel = mainDB.models.queues;
        const agentModel = mainDB.models.Agent;
        const userSessionModel = mainDB.models.user_session;
        const campaign = state.campaign;

        const queue: any = await queueModel.findOne({ campaign_uuid: state.campaignId }, { _id: 1, extension: 1, domain: 1, settings: 1 }).lean();
        if (!queue) {
            state.queueKey = null;
            // Preview campaigns have no queue: report the joined agents instead.
            return this.membersAsAgents(campaign, userSessionModel);
        }
        // The queue's record id: the dialplan's campaign route and the queue's
        // agent service both resolve a queue by this, and it cannot collide the
        // way an extension can.
        state.queueKey = String(queue._id);
        const rows: any[] = await agentModel.find({ queue_uuid: queue._id }).lean();
        const busy = state.busyAgentExtensions();
        const wrapDefault = Number(campaign?.dialerSetting?.wrapup_time) || 0;
        const nowSec = Math.floor(Date.now() / 1000);

        const userUuids = rows.map((row) => clean(row?.user_detail?.user_uuid)).filter(Boolean);
        const sessions: any[] = userUuids.length
            ? await userSessionModel.find({ userUuid: { $in: userUuids } }, { userUuid: 1, online: 1, status: 1 }).lean()
            : [];
        const onlineByUser = new Map<string, boolean>();
        for (const session of sessions) {
            if (session?.online) onlineByUser.set(String(session.userUuid), true);
        }

        return rows.map((row) => {
            const extension = clean(row?.user_detail?.extension) || clean(row?.name).split("@")[0];
            const status = clean(row?.status);
            const rowState = clean(row?.state);
            const userUuid = clean(row?.user_detail?.user_uuid) || null;
            const lastEnd = Number(row?.last_bridge_end) || 0;
            const wrap = Number(row?.wrap_up_time) || wrapDefault;
            const since = Number(row?.last_status_change) ? Number(row.last_status_change) * 1000 : null;

            let duty: AgentRow["duty"];
            const statusLower = lower(status);
            const stateLower = lower(rowState);
            if (LOGGED_OUT.has(statusLower) || LOGGED_OUT.has(stateLower)) duty = "offline";
            else if (userUuid && !onlineByUser.get(userUuid)) duty = "offline";
            else if (busy.has(extension) || ON_CALL_STATES.has(stateLower) || ON_CALL_STATES.has(statusLower)) duty = "on_call";
            else if (lastEnd && wrap && nowSec < lastEnd + wrap) duty = "wrap_up";
            else if (BREAK_STATUSES.has(statusLower)) duty = "break";
            else if (AVAILABLE_STATUSES.has(statusLower)) duty = "idle";
            else duty = "break";

            const call = state.liveCalls().find((item) => item.status !== "ended" && item.agentExtension === extension);
            return {
                name: clean(row?.user_detail?.name) || extension,
                extension,
                userUuid,
                status,
                state: rowState,
                duty,
                since,
                callPhone: call?.phone || null,
                callContact: call?.contactName || null,
            };
        });
    }

    private static async membersAsAgents(campaign: any, userSessionModel: any): Promise<AgentRow[]> {
        const members: any[] = Array.isArray(campaign?.members) ? campaign.members : [];
        if (!members.length) return [];
        const userUuids = members.map((member) => clean(member?.user_uuid)).filter(Boolean);
        const sessions: any[] = await userSessionModel.find({ userUuid: { $in: userUuids } }, { userUuid: 1, online: 1, status: 1 }).lean();
        const byUser = new Map(sessions.map((session) => [String(session.userUuid), session]));
        return members.map((member) => {
            const session: any = byUser.get(clean(member?.user_uuid));
            const online = Boolean(session?.online);
            const status = lower(session?.status);
            return {
                name: `${clean(member?.first_name)} ${clean(member?.last_name)}`.trim() || clean(member?.extension),
                extension: clean(member?.extension),
                userUuid: clean(member?.user_uuid) || null,
                status: online ? clean(session?.status) || "online" : "offline",
                state: "",
                duty: !online ? "offline" : status === "busy" ? "on_call" : status === "dnd" ? "break" : "idle",
                since: null,
                callPhone: null,
                callContact: null,
            };
        });
    }

    /* ── leads ───────────────────────────────────────────────────────────── */

    private static async tenantModels(campaign: any) {
        const tenantDbName = CommonHelper.deriveTenantDbNameFromDomain(campaign?.domain);
        if (!tenantDbName) throw new Error(`cannot derive tenant database from domain ${campaign?.domain}`);
        const tenantDB = await DatabaseManager.getInstance().getTenantConnection(tenantDbName);
        return {
            CampaignNumberModel: tenantDB.models.campaign_number,
            CampaignCallLogModel: tenantDB.models.campaign_call_logs,
            tenantDbName,
        };
    }

    /**
     * The abandon rate the law cares about is per campaign over 30 days, not
     * per engine run. Counters therefore start from what the call log already
     * holds for the last 30 days, and are re-read from it every so often, so a
     * restart cannot reset the rate to zero and let the dialer over-dial.
     */
    private static async seedCountersFromHistory(state: CampaignLiveState): Promise<void> {
        const { CampaignCallLogModel: callLogModel } = await this.tenantModels(state.campaign);
        if (!callLogModel) return;
        const since = new Date(Date.now() - ROLLING_WINDOW_MS);
        const rows: any[] = await callLogModel.aggregate([
            { $match: { campaignId: state.campaignId, time: { $gte: since } } },
            { $group: { _id: { $toUpper: { $ifNull: ["$status", ""] } }, n: { $sum: 1 } } },
        ]);
        const by = new Map<string, number>(rows.map((row) => [String(row._id || ""), Number(row.n) || 0]));
        const count = (...keys: string[]) => keys.reduce((sum, key) => sum + (by.get(key) || 0), 0);
        const answered = count("ANSWERED", "COMPLETED");
        const abandoned = count("ABANDONED");
        const machine = count("MACHINE", "ANSWERING_MACHINE", "VOICEMAIL_LEFT");
        const busy = count("USER_BUSY", "BUSY", "CALL_REJECTED");
        const noAnswer = count("NO_ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL");
        const dialed = Array.from(by.values()).reduce((sum, n) => sum + n, 0);
        state.counters = {
            ...emptyCounters(),
            dialed,
            answeredLive: answered + abandoned,
            bridged: answered,
            abandoned,
            machine,
            skipped: 0,
            complianceAbandoned: 0,
            noAnswer,
            busy,
            failed: Math.max(0, dialed - answered - abandoned - machine - noAnswer - busy),
        };
        state.countersSeededAt = Date.now();
    }

    private static async countLeads(campaign: any): Promise<LeadCounts> {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
        const campaignId = new mongoose.Types.ObjectId(String(campaign._id));
        const now = new Date();
        const rows: any[] = await campaignNumberModel.aggregate([
            { $match: { campaignId } },
            {
                $group: {
                    _id: null,
                    total: { $sum: 1 },
                    dnc: { $sum: { $cond: [{ $eq: ["$isDnc", true] }, 1, 0] } },
                    due: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$isDnc", true] },
                                        { $eq: ["$requestStatus", "SCHEDULED"] },
                                        { $or: [{ $eq: ["$startExecutionDate", null] }, { $lte: ["$startExecutionDate", now] }] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    future: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$isDnc", true] },
                                        { $eq: ["$requestStatus", "SCHEDULED"] },
                                        { $gt: ["$startExecutionDate", now] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    callbacks: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$isDnc", true] },
                                        { $eq: ["$requestStatus", "CALLBACK_SCHEDULED"] },
                                        { $or: [{ $eq: ["$startExecutionDate", null] }, { $lte: ["$startExecutionDate", now] }] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    inProgress: { $sum: { $cond: [{ $eq: ["$requestStatus", "IN_PROCESS"] }, 1, 0] } },
                    completed: { $sum: { $cond: [{ $eq: ["$requestStatus", "COMPLETED"] }, 1, 0] } },
                    exhausted: { $sum: { $cond: [{ $eq: ["$requestStatus", "ATTEMPT_LIMIT_EXHAUSTED"] }, 1, 0] } },
                },
            },
        ]);
        const row = rows[0] || {};
        const counts: LeadCounts = {
            total: Number(row.total) || 0,
            due: Number(row.due) || 0,
            future: Number(row.future) || 0,
            inProgress: Number(row.inProgress) || 0,
            completed: Number(row.completed) || 0,
            exhausted: Number(row.exhausted) || 0,
            callbacks: Number(row.callbacks) || 0,
            dnc: Number(row.dnc) || 0,
            other: 0,
        };
        counts.other = Math.max(
            0,
            counts.total - counts.due - counts.future - counts.inProgress - counts.completed - counts.exhausted - counts.callbacks - counts.dnc,
        );
        return counts;
    }

    /** Leads left IN_PROCESS by a crash or a restart go back to the list. */
    private static async recoverStaleLeads(campaign: any): Promise<void> {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
        const cutoff = new Date(Date.now() - STALE_IN_PROCESS_MS);
        await campaignNumberModel.updateMany(
            {
                campaignId: new mongoose.Types.ObjectId(String(campaign._id)),
                requestStatus: "IN_PROCESS",
                updatedAt: { $lte: cutoff },
            },
            { $set: { requestStatus: "SCHEDULED", startExecutionDate: null } },
        );
    }

    /**
     * Take the next N leads off the list, oldest due first, and mark them
     * IN_PROCESS so no other tick or agent takes the same one. Numbers on the
     * do-not-call list are skipped and flagged as they are met.
     */
    private static async claimLeads(campaign: any, wanted: number, state?: CampaignLiveState): Promise<any[]> {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
        const campaignId = new mongoose.Types.ObjectId(String(campaign._id));
        const now = new Date();
        const candidates: any[] = await campaignNumberModel.find({
            campaignId,
            requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
            isDnc: { $ne: true },
            $or: [{ startExecutionDate: null }, { startExecutionDate: { $lte: now } }],
        })
            .sort({ startExecutionDate: 1, createdAt: 1, _id: 1 })
            .limit(wanted * 3)
            .lean();

        const claimed: any[] = [];
        let heldForHours = 0;
        for (const candidate of candidates) {
            if (claimed.length >= wanted) break;
            const isDnc = await CampaignRepository.numberIsOnDncList(candidate?.contactNumber, String(campaign.company_uuid));
            if (isDnc) {
                await campaignNumberModel.updateOne({ _id: candidate._id }, { $set: { isDnc: true } });
                if (state) {
                    state.counters.skipped += 1;
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} skipped: on the do-not-call list`,
                        { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "DNC_SKIP", detail: "number on the do-not-call list" });
                }
                continue;
            }
            // A campaign that requires consent never dials a lead without it
            // on file. The lead is parked as NO_CONSENT (not an attempt) and
            // comes back if consent is recorded on the contact later.
            if (campaign?.require_consent === true && String(candidate?.consent?.status || "UNKNOWN").toUpperCase() !== "GIVEN") {
                await campaignNumberModel.updateOne(
                    { _id: candidate._id, requestStatus: candidate.requestStatus },
                    { $set: { requestStatus: "NO_CONSENT", dialerHeldReason: "No consent on file" } },
                );
                if (state) {
                    state.counters.skipped += 1;
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} skipped: no consent on file`,
                        { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "NO_CONSENT", detail: "no consent on file" });
                }
                continue;
            }
            // Never before 8 am or after 9 pm where the person is, whatever the
            // campaign's own hours say. The lead is pushed to its next opening
            // so it is not re-examined on every tick.
            const window = leadWindow(candidate?.contactNumber, campaign?.timezone || "UTC", now);
            if (!window.open && window.nextOpenAt) {
                await campaignNumberModel.updateOne(
                    { _id: candidate._id, requestStatus: candidate.requestStatus },
                    { $set: { startExecutionDate: window.nextOpenAt, dialerHeldReason: window.reason } },
                );
                heldForHours += 1;
                if (state && heldForHours <= 3) {
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} held: ${window.reason}`,
                        { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "HELD", detail: window.reason });
                }
                continue;
            }
            const result = await campaignNumberModel.updateOne(
                { _id: candidate._id, requestStatus: candidate.requestStatus },
                { $set: { requestStatus: "IN_PROCESS", dialerClaimedAt: now } },
            );
            if (result?.modifiedCount === 1) claimed.push(candidate);
        }
        if (heldForHours > 0) {
            const state = this.states.get(String(campaign._id));
            state?.record("engine", `${heldForHours} contact(s) held until 8 am their time`);
        }
        return claimed;
    }

    /* ── placing a call ──────────────────────────────────────────────────── */

    private static async originate(state: CampaignLiveState, lead: any): Promise<void> {
        const campaign = state.campaign;
        const callerIds: string[] = Array.isArray(campaign.callerId) ? campaign.callerId.filter(Boolean) : [];
        const sipCallId = randomUUID();
        const phone = clean(lead?.contactNumber);
        // One number unless the campaign rotates. When it does (a local presence
        // pool), the number sharing the lead's area code is preferred; a random
        // one only when none matches.
        const areaCodeOf = (value: string) => {
            const digits = String(value || "").replace(/\D/g, "");
            const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
            return national.length === 10 ? national.slice(0, 3) : "";
        };
        let callerId = "";
        if (callerIds.length) {
            if (campaign.rotateCallerId === false || callerIds.length === 1) {
                callerId = callerIds[0];
            } else {
                const wanted = areaCodeOf(phone);
                callerId =
                    (wanted && callerIds.find((candidate) => areaCodeOf(candidate) === wanted)) ||
                    callerIds[Math.floor(Math.random() * callerIds.length)];
            }
        }
        if (this.dryRun) {
            // Nothing is placed, so nothing may be counted or written back: the
            // lead goes straight back to the list for a minute and the board
            // only records what would have happened.
            console.log(`[dialer] DRY RUN would dial ${phone} for campaign ${campaign.name} as ${callerId || "(no caller ID)"}`);
            state.record("engine", `Dry run: would dial ${phone}`);
            const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
            await campaignNumberModel.updateOne(
                { _id: lead._id, requestStatus: "IN_PROCESS" },
                { $set: { requestStatus: "SCHEDULED", startExecutionDate: new Date(Date.now() + 60 * 1000) } },
            );
            return;
        }

        const call = state.addDial({
            sipCallId,
            campaignNumberId: String(lead._id),
            contactId: lead?.contactId ? String(lead.contactId) : null,
            contactName: clean(lead?.contactName),
            phone,
            callerId,
            attempt: (Number(lead?.totalCallAttempts) || 0) + 1,
            maxAttempts: Number(campaign?.dialerSetting?.max_attempt_per_record) || null,
        });

        if (!callerId) {
            state.notes = ["The campaign has no caller ID, so nothing can be dialled."];
            await this.writeBack(state, state.endCall(call, "NO_CALLER_ID", 0));
            return;
        }

        const payload = {
            companyId: String(campaign.company_uuid),
            siteId: campaign.siteId ?? null,
            campaignName: campaign.name,
            campaignId: state.campaignId,
            campaignNumberId: String(lead._id),
            domain: campaign.domain,
            // The queue the answered call is dropped into, by record id. The
            // dialplan's campaign route turns it into the same queue actions an
            // inbound number gets, and the queue script rings the campaign's agents.
            forwardValue: state.queueKey || campaign.queue_extension || "",
            campaignType: clean(campaign.dialMethod).toUpperCase(),
            amd: campaign?.dialerSetting?.answering_detection_machine ?? null,
            autoAnswer: campaign?.dialerSetting?.auto_answering ?? null,
            campaignStatus: campaign.campaignStatus,
            contactName: clean(lead?.contactName),
            contactId: lead?.contactId ? String(lead.contactId) : null,
            callerId,
            contactPhone: phone,
            sipCallId,
        };

        NatsController.publish("campaign-system-events-response", [payload]);
    }

    /* ── switch events ───────────────────────────────────────────────────── */

    private static onSwitchEvent(subject: string, payload: any): void {
        const campaignId = clean(payload?.campaign_uuid);
        const type = clean(payload?.type) || subject.replace(/^callcenter\./, "");
        let state = campaignId ? this.states.get(campaignId) : undefined;
        if (!state) {
            // The campaign id is not always on every leg; fall back to the SIP id the engine chose.
            const sipCallId = clean(payload?.sip_call_id);
            if (sipCallId) {
                for (const candidate of this.states.values()) {
                    if (candidate.matchCall({ sip_call_id: sipCallId })) {
                        state = candidate;
                        break;
                    }
                }
            }
        }
        if (!state) {
            // A customer calling the campaign's number in: the queue events carry
            // the queue id, not the campaign's. That queue belongs to exactly one
            // campaign, so the call still lands on the right board.
            const queueId = clean(payload?.queue_uuid) || clean(payload?.queue) || clean(payload?.cc_queue_id);
            if (queueId) {
                for (const candidate of this.states.values()) {
                    const own = clean(candidate.campaign?.queue_uuid);
                    const ownName = clean(candidate.campaign?.queue);
                    if ((own && own === queueId) || (ownName && ownName === queueId)) {
                        state = candidate;
                        break;
                    }
                }
            }
        }
        if (!state) return;
        const settings = settingsFromDialerSetting(state.campaign?.dialerSetting);
        const ended = state.applyEvent(type, payload, settings.complianceAbandonSeconds);
        if (ended) {
            void this.writeBack(state, ended).then(() => this.wake());
        } else if (["call-answered", "call-bridge", "queue-call-bridge", "member-offered"].includes(type)) {
            // An answer or a bridge changes how many lines to open; do not wait for the tick.
            this.wake();
        } else {
            this.push(state, false);
        }
    }

    /**
     * Record the outcome on the lead exactly the way the CDR webhook would,
     * so attempts, retries, call logs and analytics all follow the one rule.
     */
    private static async writeBack(state: CampaignLiveState, call: LiveCall): Promise<void> {
        if (call.origin !== "engine" || call.writtenBack) return;
        call.writtenBack = true;
        const campaign = state.campaign;
        const answered = call.outcome === "ANSWERED";
        const hangupCause =
            call.outcome === "ANSWERED" ? "ANSWERED"
            : call.outcome === "ABANDONED" ? "ABANDONED"
            : call.outcome === "MACHINE" ? (call.hangupCause === "VOICEMAIL_LEFT" ? "VOICEMAIL_LEFT" : "ANSWERING_MACHINE")
            : clean(call.hangupCause) || "NO_ANSWER";
        try {
            await CampaignRepository.contactActivityCallSave({
                type: "CAMPAIGN",
                value: state.campaignId,
                CampaignNumberUuid: call.campaignNumberId,
                ContactUUID: call.contactId,
                CampaignType: clean(campaign.dialMethod).toUpperCase(),
                sipcallID: call.sipCallId || call.callUuid,
                callID: call.callUuid,
                status: answered ? "COMPLETED" : call.outcome === "MACHINE" ? hangupCause : call.outcome,
                hangupCause,
                billsec: answered ? call.talkSec : 0,
                duration: Math.max(0, Math.round(((call.endedAt || Date.now()) - call.dialedAt) / 1000)),
                extension: answered ? call.agentExtension || "" : "",
                phone: call.phone,
                name: call.contactName,
                direction: "Outbound",
                didNumber: call.callerId,
                didName: "",
                time: new Date(call.dialedAt).toISOString(),
                domain: campaign.domain,
                accountcode: String(campaign.company_uuid),
                company_uuid: String(campaign.company_uuid),
                isVoicemail: hangupCause === "VOICEMAIL_LEFT",
                userDetail: {
                    company_uuid: String(campaign.company_uuid),
                    domain: campaign.domain,
                    extension: call.agentExtension || "",
                },
            });
        } catch (error: any) {
            console.error(`[dialer] write-back failed for lead ${call.campaignNumberId}:`, error?.message || error);
            state.notes = [`Could not record the last call outcome: ${error?.message || error}`];
        }
    }

    private static async completeCampaign(state: CampaignLiveState): Promise<void> {
        const mainDB = await DatabaseManager.getInstance().getMainDB();
        await mainDB.models.campaign.updateOne(
            { _id: new mongoose.Types.ObjectId(state.campaignId), campaignStatus: "PROCESSING" },
            { $set: { campaignStatus: "COMPLETED" } },
        );
        state.campaign.campaignStatus = "COMPLETED";
        state.health = { state: "completed", reason: "Every contact has been worked." };
        state.record("engine", "Campaign completed: no contacts left to dial");
        try {
            await CampaignRepository.refreshAnalyticsForCampaign(state.campaignId, state.campaign);
        } catch (error: any) {
            console.error(`[dialer] analytics refresh after completion failed:`, error?.message || error);
        }
        this.broadcastState(state.campaign, "COMPLETED");
        this.push(state, true);
    }

    /* ── pushing the board ───────────────────────────────────────────────── */

    private static push(state: CampaignLiveState, force: boolean): void {
        const now = Date.now();
        if (!force && !state.dirty && now - state.lastPushAt < PUSH_EVERY_MS) return;
        state.dirty = false;
        state.lastPushAt = now;
        const domain = clean(state.campaign?.domain);
        if (!domain) return;
        NatsController.publish("socket.emitRoom", {
            socketId: domain,
            emitter: "campaign-live-stats",
            payload: state.snapshot(),
        });
    }

    /** Tell every browser in the tenant that a campaign changed state (start, pause, complete). */
    public static broadcastState(campaign: any, campaignStatus: string): void {
        const domain = clean(campaign?.domain);
        if (!domain) return;
        NatsController.publish("socket.emitRoom", {
            socketId: domain,
            emitter: "campaign-state-update",
            payload: { ...campaign, campaignStatus, _id: String(campaign?._id) },
        });
    }
}
