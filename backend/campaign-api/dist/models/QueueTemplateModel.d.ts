import { Schema } from "mongoose";
import { IQueue } from "./interfaces/IQueue";
export declare const QueueTemplateSchema: Schema<IQueue, import("mongoose").Model<IQueue, any, any, any, import("mongoose").Document<unknown, any, IQueue, any, {}> & IQueue & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IQueue, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<IQueue>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<IQueue> & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}>;
