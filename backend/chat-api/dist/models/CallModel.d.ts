import { CallAttributes } from "./request/CallAttributes";
export declare const CallModel: import("mongoose").Model<CallAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, CallAttributes, {}, {}> & CallAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
