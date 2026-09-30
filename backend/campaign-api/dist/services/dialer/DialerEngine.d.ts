import "moment-timezone";
/** The start of the abandon-rate measurement window for this campaign. */
export declare function abandonWindowStart(campaign: any, now: number): Date;
export declare class DialerEngine {
    private static states;
    private static timer;
    private static ticking;
    private static wakeRequested;
    private static started;
    static get enabled(): boolean;
    static get dryRun(): boolean;
    /**
     * Only one copy of this process may tick. The live state is an in-memory
     * Map, so two instances (pm2 cluster mode, or a clone of the box that kept
     * the production .env) would each open lines for the same campaigns and
     * dial every lead twice. pm2 numbers cluster instances from 0 in
     * NODE_APP_INSTANCE; clones set it to 1 by convention to switch crons off.
     * Instance 0 - or an unset variable, which is plain fork mode - dials.
     */
    static get instanceMayDial(): {
        ok: boolean;
        instance: string;
    };
    static start(): Promise<void>;
    static stop(): void;
    /** Ask for an immediate tick (after a start/pause/edit) instead of waiting for the next one. */
    static wake(): void;
    static snapshot(campaignId: string): any | null;
    static snapshotsForCompany(companyUuid: string): any[];
    private static tick;
    private static runCampaign;
    /** The one small collection this engine and the queue picker share. */
    private static reservationStore;
    /** The holds still in force, by queue login. Never throws: a dialer that
     *  cannot read holds must still dial. */
    private static liveReservations;
    /**
     * Hold one named agent for one call.
     *
     * One atomic write, so two campaigns (or two copies of this process)
     * racing for the last free person cannot both win: the loser's insert
     * collides on the login and it moves on to the next person.
     */
    private static reserveAgent;
    /** Hold whoever has been free longest; try the next when a seat is taken. */
    private static holdFreeAgent;
    /**
     * Let a held agent go. Only ever releases this call's own hold, so a stale
     * release can never free somebody another call is holding.
     */
    private static releaseReservation;
    /**
     * Holds this campaign is still carrying for calls it no longer has.
     *
     * Releasing each hold as its call ends is the normal path; this is what
     * makes a crash, a restart, a pause or a stop safe, because nothing else
     * would let those people go before their expiry. A hold must never be able
     * to strand an agent.
     */
    private static releaseOrphanReservations;
    /**
     * Who in this campaign's queue is free right now.
     *
     * The duty rule is the same one the queue's own agent service applies when
     * it picks who to ring, so the dialer and the queue agree on "idle":
     * status Available, not in a call state, past their wrap-up, and with a
     * live browser session so a crashed tab cannot leave a ghost "Available".
     */
    private static loadAgents;
    private static membersAsAgents;
    private static tenantModels;
    /**
     * The abandon rate the law cares about is per campaign over 30 days, not
     * per engine run. Counters therefore start from what the call log already
     * holds for the last 30 days, and are re-read from it every so often, so a
     * restart cannot reset the rate to zero and let the dialer over-dial.
     */
    private static seedCountersFromHistory;
    private static countLeads;
    /** Leads left IN_PROCESS by a crash or a restart go back to the list. */
    private static recoverStaleLeads;
    /**
     * Take the next N leads off the list, oldest due first, and mark them
     * IN_PROCESS so no other tick or agent takes the same one. Numbers on the
     * do-not-call list are skipped and flagged as they are met.
     */
    private static claimLeads;
    private static originate;
    private static onSwitchEvent;
    /**
     * Record the outcome on the lead exactly the way the CDR webhook would,
     * so attempts, retries, call logs and analytics all follow the one rule.
     */
    private static writeBack;
    /** Stop a running campaign because its calling hours ended. True when this tick did it. */
    private static pauseForHours;
    /** Start a campaign the engine paused for its hours, now that they are open. */
    private static resumeAfterHours;
    private static completeCampaign;
    private static push;
    /** Tell every browser in the tenant that a campaign changed state (start, pause, complete). */
    static broadcastState(campaign: any, campaignStatus: string): void;
}
