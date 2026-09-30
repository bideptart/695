import { Schema, Document } from "mongoose";
export interface IAgentSchedule extends Document {
    company_uuid: string;
    domain: string;
    user_uuid: string;
    date: string;
    timezone: string;
    blocks: Array<{
        start: string;
        end: string;
        code: string;
        label?: string;
    }>;
    published: boolean;
    published_at?: Date | null;
    updated_by?: string;
    updated_at?: Date;
    created_at?: Date;
}
export declare const AgentScheduleSchema: Schema<IAgentSchedule>;
