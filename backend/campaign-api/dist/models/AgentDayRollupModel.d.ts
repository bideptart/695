import { Schema } from "mongoose";
export interface IAgentDayRollup {
    company_uuid: string;
    timezone: string;
    date: string;
    user_uuid: string;
    name: string;
    extension: string;
    day_end: Date;
    summary: Record<string, any> | null;
    breaks: Record<string, any>[];
    preview: Record<string, any>[];
    computed_at: Date;
}
export declare const ROLLUP_MARKER = "*";
export declare const AgentDayRollupSchema: Schema<IAgentDayRollup, import("mongoose").Model<IAgentDayRollup, any, any, any, import("mongoose").Document<unknown, any, IAgentDayRollup, any, {}> & IAgentDayRollup & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IAgentDayRollup, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<IAgentDayRollup>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<IAgentDayRollup> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>;
