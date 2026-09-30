import { IQueueAgent } from './request/IQueueAgent';
declare const QueueAgentModel: import("mongoose").Model<IQueueAgent, {}, {}, {}, import("mongoose").Document<unknown, {}, IQueueAgent, {}, {}> & IQueueAgent & Required<{
    _id: import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>;
export default QueueAgentModel;
