import { IChatRequestAttributes } from "./request/IChatRequestAttributes";
export declare const ChatRequest: import("mongoose").Model<IChatRequestAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, IChatRequestAttributes, {}, {}> & IChatRequestAttributes & Required<{
    _id: string | import("mongoose").Types.ObjectId;
}> & {
    __v: number;
}, any>;
