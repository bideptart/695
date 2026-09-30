import { ICampaignActiveListRequest, ICampaignDetailById, ICampaignGlobalSearchRequest, ICampaignGlobalSearchResult, ICampaignList, ICampaignListRequest, ICampaignMemberLeadListRequest, ICampaignMemberListRequest, ICampaignSkipLeadRequest, IChangeStateRequest, IContactActivityNoteSaveRequest, IDeleteCampaignSingle, IPaginatedCampaignList, IPaginatedCampaignMemberList, IRandomLeadRequest, ISaveCampaignRequest } from "@/interfaces/ICampaignRequest";
import { ICampaignAgentActivity } from "@/models/interfaces/ICampaignAgentActivity";
import { IUser } from "@/RequestWithUser";
import "moment-timezone";
import mongoose, { Types } from "mongoose";
import { BaseTenantRepository } from "./BaseTenantRepository";
export declare class CampaignRepository extends BaseTenantRepository {
    private static readonly REALTIME_RESERVATION_BATCH_SIZE;
    private static readonly CAMPAIGN_LEAD_ASSIGNMENT_EMITTER;
    private static readonly CAMPAIGN_ANALYTICS_UPDATED_EMITTER;
    private static readonly ANALYTICS_FRESHNESS_WINDOW_MS;
    private static readonly MAX_RESERVATION_SCAN;
    private static readonly ACTIVE_RESERVATION_AGENT_STATUSES;
    private static getDncModel;
    /** Used by the dialer engine, which has a campaign but no request user. */
    static numberIsOnDncList(phone: string | null | undefined, companyUuid: string): Promise<boolean>;
    /** Recompute the stored outcome counters for a campaign the engine just finished. */
    static refreshAnalyticsForCampaign(campaignId: string, campaign: any): Promise<void>;
    /** Every campaign gets a queue and agent rows: server-dialled modes deliver
     *  the answered customer through it, and a customer who calls the campaign
     *  number back is routed to it whatever the mode (6 Sep 2026). */
    private static usesCampaignQueue;
    private static escapeRegex;
    private static isRealtimeReservationDialMethod;
    /** How long a preview reservation lasts: at least two minutes, and always
     *  longer than the campaign's own preview time plus a little grace. A fixed
     *  120 s lapsed under a 300 s preview and the lead was taken off the agent's
     *  screen while they were still reading it. */
    private static reservationWindowSeconds;
    private static getReservationExpiryDate;
    /** How long a lead stays locked to the agent while their call is up. The
     *  outcome report winds this back to the ordinary preview window the moment
     *  the call ends, so the full hour only ever applies when no report arrives
     *  at all: a bound, never a permanent lock. */
    private static readonly CALL_IN_FLIGHT_LOCK_SECONDS;
    private static readonly RESERVATION_GRACE_SECONDS;
    private static readonly FAR_END_NEVER_REACHED_CAUSES;
    private static readonly REACHED_ONLY_IF_RANG_CAUSES;
    private static readonly RING_EVIDENCE_SECONDS;
    private static readonly UNREACHED_RETRY_LADDER_MINUTES;
    private static readonly MAX_UNREACHED_RETRIES;
    /** Did this call actually reach the number? Talk time, an answered status
     *  or any ringing evidence says yes; only the causes above say no. A cause
     *  nobody listed is treated as reached, so the attempt is spent exactly as
     *  it always was. */
    static callReachedFarEnd(report: any): boolean;
    /** When to try again after a call that never reached the number. */
    static unreachedRetryAt(tries: number, now?: Date): Date;
    /** Put this lead in this agent's hands for `seconds`, and keep it there.
     *  A lead another agent is still holding is never taken. Returns whether
     *  the agent now holds it. */
    private static holdLeadForAgent;
    /** The call is over: the long in-flight hold goes back to the ordinary
     *  preview window, so the agent keeps the lead through wrap-up and nothing
     *  longer. $min never lengthens a reservation. */
    private static endLeadCallHold;
    private static readonly ON_DUTY_AGENT_STATUSES;
    private static isAgentEligibleForRealtimeReservations;
    private static getActiveRealtimeReservationAgentCount;
    private static getExpiredReservationMatch;
    private static releaseLeadReservation;
    private static reserveRealtimeLeadBuffer;
    /**
     * Why an agent on duty, inside calling hours, was handed nothing. A few
     * cheap counts over the same pool the reservation query reads, answered in
     * the order a supervisor would ask: is there anything left at all, is
     * consent in the way, is everything due later, is everything with somebody
     * else. One sentence, never a spinner.
     */
    private static explainEmptyPreviewPool;
    private static getReservedCampaignNumbersForUser;
    /** The moment unit for a campaign's default_retry_period_type.
     *
     *  One definition, shared by every path that schedules the next attempt.
     *  It used to be written out twice and the call-completion path had it
     *  hard-coded to minutes, so a campaign set to "retry in 4 hours" retried
     *  in 4 minutes. Keep this the only place the unit is decided.
     */
    /** Turn a disposition id list from the wire into clean 24-hex ids. */
    private static normaliseDispositionIdsStatic;
    /**
     * How long to wait before the next attempt, given how many have been made.
     * The ladder gives a different wait per attempt - entry 0 after the first,
     * entry 1 after the second - and anything past its end, or no ladder at all,
     * uses the campaign's default period. A ladder step that is not a positive
     * number is ignored rather than trusted.
     */
    private static retryDelayFor;
    private static retryPeriodUnit;
    private static getNextStartExecutionDate;
    private static getDefaultRuntimeAnalytics;
    private static enqueueCampaignLeadAssignment;
    private static notifyCampaignLeadAssignmentCompletion;
    private static getOnlineCompanySocketIds;
    private static notifyCampaignAnalyticsSyncCompletion;
    private static buildCampaignAnalyticsSyncJobId;
    private static buildCampaignDeleteCleanupJobId;
    private static enqueueCampaignAnalyticsSync;
    private static enqueueCampaignDeleteCleanup;
    private static reconcileCampaignDncStatus;
    private static queueOrRunCampaignAnalyticsSync;
    private static cleanupDeletedCampaignData;
    private static queueOrRunCampaignDeleteCleanup;
    private static getStoredCampaignRuntimeAnalytics;
    static validateAssignedLead(requestData: {
        campaignId: string;
        campaignNumberId: string;
    }, userData: IUser): Promise<{
        valid: boolean;
        code: string;
        message: string;
        shouldRefresh: boolean;
    }>;
    private static getDefaultMemberRuntimeAnalytics;
    private static computeMemberCampaignRuntimeAnalytics;
    private static computeCampaignRuntimeAnalytics;
    private static syncCampaignAnalyticsModel;
    private static syncCampaignMemberAnalyticsModel;
    private static syncCampaignAnalyticsAndMembers;
    private static buildDncCompanyScope;
    private static isNumberInDnc;
    private static getScopedDncNormalizedPhoneSet;
    private static getNextNonDncAssignedCampaignRows;
    private static getNextNonDncReservedCampaignRows;
    private static refreshDncStatusForCampaignNumbers;
    static campaignList(requestData: ICampaignListRequest, userData: IUser): Promise<IPaginatedCampaignList>;
    static campaignGlobalSearch(requestData: ICampaignGlobalSearchRequest, userData: IUser): Promise<ICampaignGlobalSearchResult>;
    static campaignUpsert(requestData: ISaveCampaignRequest, userData: IUser): Promise<object>;
    static deleteCampaign(requestData: IDeleteCampaignSingle, userData: IUser): Promise<object>;
    static campaignTemplateList(requestData: ICampaignListRequest, userData: IUser): Promise<IPaginatedCampaignList>;
    static campaignTemplateUpsert(requestData: ISaveCampaignRequest, userData: IUser): Promise<object>;
    static deleteCampaignTemplate(requestData: IDeleteCampaignSingle, userData: IUser): Promise<object>;
    static campaignDetailByIdTemplate(requestData: ICampaignDetailById, userData: IUser): Promise<ICampaignList>;
    static campaignDetailById(requestData: ICampaignDetailById, userData: IUser): Promise<ICampaignList>;
    static campaignRuntimeAnalytics(requestData: ICampaignDetailById, userData: IUser): Promise<object>;
    static changeCampaignState(requestData: IChangeStateRequest, userData: IUser): Promise<Boolean>;
    static campaignRandomLead(requestData: IRandomLeadRequest, userData: IUser, contactNumberLimit?: any, campaignType?: any): Promise<Object>;
    static companyActiveCampaignList(requestData: ICampaignActiveListRequest, userData: IUser): Promise<IPaginatedCampaignList>;
    static memberCampaign(requestData: ICampaignMemberListRequest, userData: IUser): Promise<Object>;
    static memberCampaignLeadList(requestData: ICampaignMemberLeadListRequest, userData: IUser): Promise<IPaginatedCampaignMemberList>;
    static campaignContactDetails(requestData: any, userData: IUser): Promise<any[]>;
    static getCampaignAssignmentsForUsers(requestData: any, userData: IUser): Promise<any>;
    static systemPredictiveLeadRequest(requestData: any, userData: IUser): Promise<any>;
    static saveCampaignAgentActivity(requestData: Partial<ICampaignAgentActivity>, userData: IUser): Promise<boolean>;
    static campaignSkipLead(requestData: ICampaignSkipLeadRequest, userData: IUser): Promise<boolean>;
    private static previewOwnerCache;
    private static previewCampaignOwner;
    private static recordPreviewEvent;
    static campaignEventLogs(req: any): Promise<object | Array<Object>>;
    static campaignLeadWrap(req: any, userData: IUser): Promise<object | Array<Object>>;
    static contactActivityCallSave(request: any): Promise<object>;
    static walletUpdateWebhook(request: any): Promise<object>;
    static contactActivityNoteSave(request: IContactActivityNoteSaveRequest, userData: IUser): Promise<object | boolean>;
    static campaignContactAssignment(leads: any[], members: any[]): Promise<{
        leads: any[];
        memberAssignments: Map<string, number>;
    }>;
    static campaignRandomContacts(userData: IUser, contactLimit: number, campaignId: string, campaignType?: string | null): Promise<{
        randomContacts: any[];
        campaignDetail: (mongoose.FlattenMaps<any> & Required<{
            _id: unknown;
        }> & {
            __v: number;
        })[] | (mongoose.FlattenMaps<any> & Required<{
            _id: unknown;
        }> & {
            __v: number;
        });
    }>;
    static openCampaignList(companyId: string): Promise<{
        openCampaignList: any[];
        openCampaignIds: any[];
    }>;
    static LeadAssignmentHandler(members: any, campaignId: Types.ObjectId, isNewCampaign: Boolean, userData: IUser, options?: {
        syncAnalyticsAfterAssignment?: boolean;
    }): Promise<any>;
    static processCampaignLeadAssignmentJob({ members, campaignId, isNewCampaign, userData, }: {
        members: any;
        campaignId: string;
        isNewCampaign?: boolean;
        userData: IUser;
    }): Promise<void>;
    static processCampaignAnalyticsSyncJob({ campaignId, userData, options, }: {
        campaignId: string;
        userData: IUser;
        options?: {
            refreshDncStatus?: boolean;
        };
    }): Promise<void>;
    static processCampaignDeleteCleanupJob({ campaignId, companyUuid, userData, }: {
        campaignId: string;
        companyUuid: string;
        userData: IUser;
    }): Promise<void>;
    static saveMemberCallAnalytics(requestData: any, memberUserId: any): Promise<void>;
}
