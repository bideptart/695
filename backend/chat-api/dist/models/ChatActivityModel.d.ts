import { IChatActivityAttributes } from "./request/IChatActivityAttributes";
export declare const ChatActivities: import("mongoose").Model<IChatActivityAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, IChatActivityAttributes, {}, {}> & IChatActivityAttributes & Required<{
    _id: string | import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>;
