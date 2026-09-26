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
    private static getReservationExpiryDate;
    private static isAgentEligibleForRealtimeReservations;
    private static getActiveRealtimeReservationAgentCount;
    private static getExpiredReservationMatch;
    private static releaseLeadReservation;
    private static reserveRealtimeLeadBuffer;
    private static getReservedCampaignNumbersForUser;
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
