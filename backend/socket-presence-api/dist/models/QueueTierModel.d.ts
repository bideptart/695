import { IQueueTier } from './request/IQueueTier';
declare const QueueTierModel: import("mongoose").Model<IQueueTier, {}, {}, {}, import("mongoose").Document<unknown, {}, IQueueTier, {}, {}> & IQueueTier & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>;
export default QueueTierModel;
