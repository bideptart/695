import { Document, Types } from "mongoose";
export interface IQueueAgent extends Document {
    instance_id: string;
    queue_uuid: Types.ObjectId;
    name: string;
    user_detail: Record<string, any>;
    type: string;
    contact: string;
    status: string;
    state: string;
    break_reason?: any;
    pending_duty?: any;
    max_no_answer: number;
    wrap_up_time: number;
    reject_delay_time: number;
    busy_delay_time: number;
    no_answer_delay_time: number;
    last_bridge_start: number;
    last_bridge_end: number;
    last_offered_call: number;
    last_status_change: number;
    no_answer_count: number;
    calls_answered: number;
    talk_time: number;
    ready_time: number;
    external_calls_count: number;
    created_at: Date;
    updated_at: Date;
}
