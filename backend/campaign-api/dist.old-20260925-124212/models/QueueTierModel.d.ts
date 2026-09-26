import { Schema } from 'mongoose';
import { IQueueTier } from './interfaces/IQueueTier';
export declare const QueueTierSchema: Schema<IQueueTier, import("mongoose").Model<IQueueTier, any, any, any, import("mongoose").Document<unknown, any, IQueueTier, any, {}> & IQueueTier & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IQueueTier, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<IQueueTier>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<IQueueTier> & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}>;
