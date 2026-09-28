import { Document } from "mongoose";

export interface ILiveCall extends Document {
    call_uuid: string;
    agent_extension?: string;
    agent_name?: string;
    answered_at?: Date;
    call_dialed?: boolean;
    call_type: string;
    called_number?: string;
    caller_number: string;
    context_path?: string[];
    current_context?: string;
    direction?: string;
    started_at?: Date;
    status: string;
    updated_at?: Date;
    agent_status?: string;
    b_leg_uuid?: string;
    company_uuid: string;
    contact_name?: string;
    contact_uuid?: string;
    did_number?: string;
    domain?: string;
    forward_type?: string;
    forward_value?: string;
    ringing_at?: Date;
    bridged_at?: Date;
    ended_at?: Date;
    hangup_cause?: string;
    cause?: string;
    talk_time_sec?: number;
    wait_time_sec?: number;
    created_at: Date;
}
