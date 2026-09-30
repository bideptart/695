import { campaignDialMethod, campaignStatus, campaignTypeEnum, ICampaignMember } from "@/models/interfaces/ICampaign";
import { StatusEnum } from "@/models/interfaces/ICampaignNumber";
import { Types } from "mongoose";
export interface IPaginationQuery {
    page?: number;
    limit?: number;
    search?: string;
    filter_date?: {
        from: string;
        to: string;
    };
    timezone?: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
}
export interface ICampaignListRequest extends IPaginationQuery {
    groupId: string;
}
export interface ICampaignMemberLeadListRequest extends IPaginationQuery {
}
export interface ICampaignGlobalSearchRequest {
    searchText?: string;
    limit?: number;
}
export interface ISaveCampaignRequest {
    /** ISO 3166-1 alpha-2 of the country being called. */
    country?: string | null;
    /** Only dial leads whose contact has consent on file. */
    require_consent?: boolean;
    campaignId: string;
    name: string;
    campaignType: campaignTypeEnum;
    campaignStatus: campaignStatus;
    company_uuid: string;
    queue: string;
    queue_extension: string;
    siteId?: string | null;
    createdById: string;
    createdByName: string;
    contactId: string[];
    groupId: string[];
    members: ICampaignMember[];
    normalizeCampaignMembers?: ICampaignMember[];
    callerId: string[];
    systemDisposition: [Object];
    agentDisposition: [Object];
    remainingCallAttempts: string;
    description: string;
    rotateCallerId: boolean;
    allowSkipping: boolean;
    declineDispositions?: string[];
    agentOwnedRecords?: boolean;
    agentScripting: boolean;
    script: string;
    timezone: string;
    startDate: Date;
    endDate: Date;
    dialMethod: campaignDialMethod;
    dialerSetting: {
        preview_time: number;
        preview_timeout_action?: "RETURN_TO_POOL" | "DIAL";
        wrapup_time: number;
        wrapup_mode?: string;
        wait_after_call?: number;
        max_ring_time: number;
        ringing_agent_time?: number;
        max_lines?: number;
        max_calls_per_agent?: number;
        target_abandon_rate?: number;
        compliance_abandon_seconds?: number;
        min_agents_for_predictive?: number;
        dial_ahead?: boolean;
        default_retry_period: number;
        default_retry_period_type: string;
        retry_ladder?: {
            period: number;
            unit: string;
        }[];
        retry_by_outcome?: Record<string, {
            period: number;
            unit: string;
        }>;
        max_attempt_per_record: number;
        agent_contact_limit: number;
        answering_detection_machine: {
            enable: boolean;
            type: string;
            value: string;
        };
        auto_answering: {
            enable: boolean;
            timeout: number;
        };
    };
    settings: {};
}
export interface ICampaignList {
    _id?: Types.ObjectId;
    uuid: string | null;
    name: string | null;
    queue: string | null;
    domain: string | null;
    queue_extension: string | null;
    campaignType: campaignTypeEnum;
    campaignStatus: campaignStatus;
    company_uuid: string | null;
    siteId: string | null;
    createdById: string | null;
    createdByName: string | null;
    updatedById?: string | null;
    updatedByName?: string | null;
    members: ICampaignMember[];
    contactId: string[];
    groupId: string[];
    callerId: string[];
    agentDisposition: [Object];
    script: string | null;
    description: string | null;
    rotateCallerId: boolean;
    allowSkipping: boolean;
    declineDispositions?: string[];
    agentOwnedRecords?: boolean;
    agentScripting: boolean;
    timezone: string | null;
    startDate: Date | null;
    endDate: Date | null;
    dialMethod: campaignDialMethod;
    dialerSetting: {
        preview_time: number;
        preview_timeout_action?: "RETURN_TO_POOL" | "DIAL";
        wrapup_time: number;
        wrapup_mode?: string;
        wait_after_call?: number;
        max_ring_time: number;
        ringing_agent_time?: number;
        max_lines?: number;
        max_calls_per_agent?: number;
        target_abandon_rate?: number;
        compliance_abandon_seconds?: number;
        min_agents_for_predictive?: number;
        dial_ahead?: boolean;
        default_retry_period: number;
        default_retry_period_type: string;
        retry_ladder?: {
            period: number;
            unit: string;
        }[];
        retry_by_outcome?: Record<string, {
            period: number;
            unit: string;
        }>;
        max_attempt_per_record: number;
        agent_contact_limit: number;
        answering_detection_machine: {
            enable: boolean;
            type: string;
            value: string;
        };
        auto_answering: {
            enable: boolean;
            timeout: number;
        };
    };
    settings: {};
    createdAt: Date;
    updatedAt: Date;
    created_at?: Date;
    updated_at?: Date;
}
export interface IPaginatedCampaignList {
    total: number;
    limit: number;
    page: number;
    rows: ICampaignList[];
    totalPages: number;
}
export interface ICampaignGlobalSearchRow {
    _id: Types.ObjectId;
    name: string | null;
    campaignStatus: campaignStatus;
    campaignType: campaignTypeEnum;
    createdByName: string | null;
    members: any[];
    dialMethod: campaignDialMethod;
    dialerSetting: Record<string, any>;
}
export interface ICampaignGlobalSearchResult {
    rows: ICampaignGlobalSearchRow[];
}
export interface IUpdateCampaignRequest {
    leadId: string;
    groupId: Types.ObjectId[];
    firstName: string;
    middleName: string;
    lastName: string;
    phone: string;
    email: string;
    importantDate: string;
    company: string;
    website: string;
    title: string;
    industry: string;
    twitter: string;
    facebook: string;
    linkedin: string;
    street: string;
    city: string;
    state: string;
    zipcode: string;
    description: string;
    country: Object;
}
export interface IDeleteCampaignSingle {
    campaignId: string;
}
export interface IChangeStateRequest {
    campaignId: string;
    campaignStatus: campaignStatus | "RESCHEDULED";
}
export interface ICampaignDetailById {
    campaignId: string;
}
export interface IRandomLeadRequest {
    campaignId: string;
    contactLimit: number;
}
export interface ICampaignMemberListRequest extends IPaginationQuery {
}
export interface ICampaignActiveListRequest extends IPaginationQuery {
}
export interface ICampaignNumberList {
    _id?: string;
    campaignId: Types.ObjectId;
    company_uuid: string;
    createdById: string;
    contactId: Types.ObjectId;
    contactName: string | null;
    contactEmail: string | null;
    contactNumber: string | null;
    contactNumberType: string | null;
    requestStatus: 'SCHEDULED' | 'IN_PROCESS' | 'PAUSED' | 'CANCELLED' | 'INSUFFICIENT_CREDIT' | 'ERROR' | 'COMPLETED' | 'ATTEMPT_LIMIT_EXHAUSTED';
    assignedTo: string;
    leadStatus: StatusEnum;
    sipcallDetail: [Object] | {};
    disposition: {
        name: string | null;
        extension: string | null;
        uuid: string | null;
        disposition: {};
        createdAt: any;
    };
    systemDisposition: string | null;
    agentActivity: [Object] | {};
    errorResponse: string | null;
    startExecutionDate: Date | null;
    remainingCallAttempts: number | null;
    totalCallAttempts: number | null;
    isDnc: boolean;
    cost: string | null;
    createdAt: Date;
    updatedAt: Date;
}
export interface IPaginatedCampaignMemberList {
    total: number;
    limit: number;
    page: number;
    rows: ICampaignNumberList[];
    totalPages: number;
}
export interface ICampaignSkipLeadRequest {
    campaignId: Types.ObjectId;
    campaignNumberId: Types.ObjectId;
    /** Sent by the agent screen and, until now, thrown away. `status` says
     *  whether the agent declined the lead or the preview countdown ran out;
     *  `duration` is how long they held it. */
    next_action?: {
        status?: string;
        duration?: number;
        dispositionId?: string;
        dispositionName?: string;
    };
}
export interface IContactActivityNoteSaveRequest {
    contact_uuid: string;
    ContactUUID: string;
    sipcallID: string;
    campaign_detail: any;
    system_disposition?: object;
    call_status?: object;
    call_id: string;
    sipcall_id: string;
    creator_uuid: string;
    note: string;
    phone: string;
    disposition: string;
    callback_scheduled_date: string;
    /** ME books the callback to this agent (the lead's owner); ANYONE clears the owner. */
    callback_owner?: "ME" | "ANYONE" | string | null;
}
export interface ICampaignGroupSaveRequest {
    groupId: string;
    name: string;
}
export interface IGroupList {
    _id: string;
    name: string;
    company_uuid: string | null | "";
    createdById: string;
    createdByName: string;
    createdAt: Date;
    updatedAt: Date;
}
export interface IPaginatedGroupList {
    total: number;
    limit: number;
    page: number;
    rows: IGroupList[];
    totalPages: number;
}
export interface IGroupById {
    groupId: string;
}
export interface IDeleteGroupSingle {
    groupId: string;
}
export interface IPaginatedResponse<T> {
    rows: T[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
}
export interface ICallStatisticsRequestListRequest {
    page: number;
    limit: number;
    search?: string;
    dialMethod: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
}
export interface ISipCallId {
    sipcallId?: string;
    sipcallID?: string;
}
export interface IRetryCallLogRequestListRequest {
    page: number;
    limit: number;
    sipcallIds?: Array<ISipCallId | string>;
    sort?: {
        key: string;
        desc: boolean;
    };
}
