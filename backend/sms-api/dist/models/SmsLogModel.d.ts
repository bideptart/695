import { ISmsLogAttributes } from "./request/ISmsAttributes";
export declare const SmsLogModel: import("mongoose").Model<ISmsLogAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, ISmsLogAttributes, {}, {}> & ISmsLogAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
