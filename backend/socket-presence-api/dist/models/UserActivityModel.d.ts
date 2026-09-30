import { UserActivityAttributes } from "./request/UserActivityAttributes";
export declare const UserActivityModel: import("mongoose").Model<UserActivityAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, UserActivityAttributes, {}, {}> & UserActivityAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
