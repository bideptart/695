import { IQueueMember } from './request/IQueueMember';
declare const QueueMemberModel: import("mongoose").Model<IQueueMember, {}, {}, {}, import("mongoose").Document<unknown, {}, IQueueMember, {}, {}> & IQueueMember & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>;
export default QueueMemberModel;
