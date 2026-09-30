import { IMeetingAttributes } from "./request/IMeetingAttributes";
export declare const Meeting: import("mongoose").Model<IMeetingAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, IMeetingAttributes, {}, {}> & IMeetingAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
