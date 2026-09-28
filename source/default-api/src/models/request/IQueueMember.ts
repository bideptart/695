import { Document } from "mongoose";

export interface IQueueMember extends Document {
    queue: string;
    instance_id: string;
    uuid: string;
    session_uuid: string;
    cid_number: string; // The caller ID number
    cid_name?: string;
    system_epoch: number;
    joined_epoch: number;
    rejoined_epoch: number;
    bridge_epoch: number;
    abandoned_epoch: number;
    base_score: number;
    skill_score: number;
    serving_agent?: string;
    serving_system?: string;
    state: string;
    created_at: Date;
    updated_at: Date;
}
