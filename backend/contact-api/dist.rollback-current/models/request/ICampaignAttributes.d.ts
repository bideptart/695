export interface ICampaignAttributes {
    _id: string;
    uuid: string;
    name: string;
    campaignType: 'SMS' | 'MMS' | 'EMAIL' | 'CALL';
    campaignStatus: 'NEW' | 'PROCESSING' | 'PAUSE' | 'COMPLETED';
    companyId: string;
    siteId: string;
    createdById: string;
    createdByName: string;
    members: [Object];
    contactId: string[];
    groupId: string[];
    contactMethod: 'RANDOM' | 'ASCENDING' | 'DESCENDING';
    contactType: string;
    callerId: string[];
    agentDisposition: [Object];
    script: string;
    description: string;
    rotateCallerId: boolean;
    allowSkipping: boolean;
    agentScripting: boolean;
    forwardTo: 'IVR' | 'EXTENSION' | 'VOICEMAIL' | 'MESSAGE' | 'QUEUE' | 'PHONE';
    forwardToId: string;
    timezone: string;
    startDate: Date;
    startTime: string;
    endDate: Date;
    endTime: string;
    daysToRun: string[];
    holidays: string[];
    amd: boolean;
    action: 'HANGUP' | 'DROP_VOICEMAIL';
    voicemail: string;
    dialMethod: 'NORMAL' | 'PREDICTIVE' | 'AUTODIAL' | 'PREVIEW';
    setting: {
        predictive_setting: {
            ring_time: number;
            max_attempt: number;
            retry_after: number;
            call_per_second: number;
        };
        preview_dial_settings: {
            call_per_second: number;
            preview_time: number;
            wrapup_time: number;
            max_ring_time: number;
            max_attempt_per_record: number;
            skip_record: boolean;
            agent_contact_limit: number;
            default_retry_period: number;
            default_retry_period_type: string;
        };
        auto_dial_settings: {
            call_per_second: number;
            preview_time: number;
            wrapup_time: number;
            max_ring_time: number;
            max_attempt_per_record: number;
            skip_record: boolean;
            agent_contact_limit: number;
            default_retry_period: number;
            default_retry_period_type: string;
        };
    };
    createdAt: Date;
    updatedAt: Date;
}
