import { Schema } from "mongoose";
import { ICallHistory } from "../request/tenant/ICallHistory";
export declare const CallHistorySchema: Schema<ICallHistory, import("mongoose").Model<ICallHistory, any, any, any, import("mongoose").Document<unknown, any, ICallHistory, any, {}> & ICallHistory & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, ICallHistory, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<ICallHistory>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<ICallHistory> & Required<{
    _id: string;
}> & {
    __v: number;
}>;
