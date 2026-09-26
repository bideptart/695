import { IUserSessionAttributes } from "./request/IUserSessionAttributes";
export declare const UserSession: import("mongoose").Model<IUserSessionAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, IUserSessionAttributes, {}, {}> & IUserSessionAttributes & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, any>;
