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
    agentScripting: boolean;
    timezone: string;
    startDate: Date;
    endDate: Date;
    dialMethod: campaignDialMethod;
    dialerSetting: {
        preview_time: number;
        wrapup_time: number;
        max_ring_time: number;
        default_retry_period: number;
        default_retry_period_type: string;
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
