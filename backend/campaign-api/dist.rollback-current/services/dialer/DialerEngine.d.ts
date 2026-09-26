export declare class DialerEngine {
    private static states;
    private static timer;
    private static ticking;
    private static wakeRequested;
    private static started;
    static get enabled(): boolean;
    static get dryRun(): boolean;
    static start(): Promise<void>;
    static stop(): void;
    /** Ask for an immediate tick (after a start/pause/edit) instead of waiting for the next one. */
    static wake(): void;
    static snapshot(campaignId: string): any | null;
    static snapshotsForCompany(companyUuid: string): any[];
    private static tick;
    private static runCampaign;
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
    private static completeCampaign;
    private static push;
    /** Tell every browser in the tenant that a campaign changed state (start, pause, complete). */
    static broadcastState(campaign: any, campaignStatus: string): void;
}
