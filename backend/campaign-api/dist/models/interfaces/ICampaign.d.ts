import { Types } from "mongoose";
export declare enum campaignTypeEnum {
    SMS = "SMS",
    MMS = "MMS",
    EMAIL = "EMAIL",
    CALL = "CALL"
}
export declare enum campaignStatus {
    NEW = "NEW",
    PROCESSING = "PROCESSING",
    PAUSE = "PAUSE",
    COMPLETED = "COMPLETED"
}
export declare enum campaignDialMethod {
    PREDICTIVE = "PREDICTIVE",
    PROGRESSIVE = "PROGRESSIVE",
    PREVIEW = "PREVIEW",
    INBOUND = "INBOUND"
}
export interface ICampaignMember {
    user_uuid: string;
    company_uuid?: string | null;
    first_name?: string;
    last_name?: string;
    username?: string;
    email?: string;
    extension?: string;
    role?: string;
    domain?: string;
}
export interface ICampaign {
    _id: Types.ObjectId;
    name: string;
    queue: string;
    domain: string;
    queue_extension: string;
    campaignType: campaignTypeEnum;
    campaignStatus: campaignStatus;
    pausedBy?: "USER" | "HOURS" | null;
    pausedReason?: string;
    pausedAt?: Date | null;
    company_uuid: string;
    siteId?: string | null;
    createdById: string;
    createdByName: string;
    updatedById?: string | null;
    updatedByName?: string | null;
    members: ICampaignMember[];
    contactId: string[];
    groupId: string[];
    callerId: string[];
    agentDisposition: [Object];
    systemDisposition: [Object];
    script: string;
    description: string;
    rotateCallerId: boolean;
    queue_uuid?: string | null;
    require_consent?: boolean;
    allowSkipping: boolean;
    declineDispositions?: string[];
    agentOwnedRecords?: boolean;
    agentScripting: boolean;
    timezone: string;
    /** ISO 3166-1 alpha-2. Jurisdiction and number-parse hint. */
    country?: string | null;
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
}
