import { Schema } from 'mongoose';
import { IQueueAgent } from './interfaces/IQueueAgent';
export declare const QueueAgentSchema: Schema<IQueueAgent, import("mongoose").Model<IQueueAgent, any, any, any, import("mongoose").Document<unknown, any, IQueueAgent, any, {}> & IQueueAgent & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IQueueAgent, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<IQueueAgent>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<IQueueAgent> & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}>;
