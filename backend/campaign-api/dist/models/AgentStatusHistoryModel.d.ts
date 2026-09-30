import { Schema } from "mongoose";
export interface IAgentStatusHistory {
    agent: string;
    extension: string;
    domain: string;
    queue_uuid: string;
    user_uuid?: string;
    previous_status: string;
    status: string;
    state: string;
    reason?: string;
    reason_id?: string;
    source?: "agent" | "supervisor" | "system";
    by_user_uuid?: string;
    at: Date;
    at_epoch: number;
    ended_at?: Date | null;
}
export declare const AgentStatusHistorySchema: Schema<IAgentStatusHistory, import("mongoose").Model<IAgentStatusHistory, any, any, any, import("mongoose").Document<unknown, any, IAgentStatusHistory, any, {}> & IAgentStatusHistory & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IAgentStatusHistory, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<IAgentStatusHistory>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<IAgentStatusHistory> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>;
