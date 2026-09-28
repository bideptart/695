import { Document, Types } from "mongoose";

export interface IQueue extends Document {
    // user_uuid:Types.ObjectId;
    // company_uuid: Types.ObjectId;
    user_uuid: string;
    company_uuid: string;
    site_uuid?: object;
    campaign_uuid?: string;
    name: string;
    extension: string;
    manager: any; // Or define a specific interface
    members: any;
    domain: string;
    type: 'CAMPAIGN' | 'QUEUE';
    script_type: 'text' | 'library';
    script?: string;
    script_data?: string;
    agentDisposition: [Object];
    systemDisposition: [Object];
    description?: string;
    settings: {}
    connecting_message?: string;
    moh?: string;
    wrap_seconds: number;
    disposition?: string;
    auto_answer: boolean;
    show_call_source: boolean;
    show_customer_number: boolean;
    announce_wait_time: boolean;
    call_recording: boolean;
    rotate_caller_id: boolean;
    moh_sound: string;
    time_base_score: string;
    max_wait_time: number;
    max_wait_time_with_no_agent: number;
    max_wait_time_with_no_agent_time_reached: number;
    tier_rules_apply: 'true' | 'false';
    tier_rule_wait_second: number;
    after_max_wait_time?: string;
    announcements?: any;
    advance_queue?: any;
    config_applied: boolean;
    created_at: Date;
    updated_at: Date;
}

