import { Schema } from 'mongoose';
import { IQueueMember } from './interfaces/IQueueMember';
export declare const QueueMemberSchema: Schema<IQueueMember, import("mongoose").Model<IQueueMember, any, any, any, import("mongoose").Document<unknown, any, IQueueMember, any, {}> & IQueueMember & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IQueueMember, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<IQueueMember>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<IQueueMember> & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}>;
