import { Schema } from "mongoose";
import { IContactActivityAttributes } from "../request/tenant/IContactActivityAttributes";
export declare const contactActivitySchema: Schema<IContactActivityAttributes>;
export declare const ContactActivity: import("mongoose").Model<IContactActivityAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, IContactActivityAttributes, {}, {}> & IContactActivityAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
