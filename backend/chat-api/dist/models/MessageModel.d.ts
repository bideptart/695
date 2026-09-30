import mongoose from "mongoose";
import { MessageAttributes } from "./request/MessageAttributes";
export declare enum eventStatus {
    START = "START",
    PENDING = "PENDING",
    COMPLETED = "COMPLETED",
    CANCELED = "CANCELED"
}
export declare const MessageModel: mongoose.Model<MessageAttributes, {}, {}, {}, mongoose.Document<unknown, {}, MessageAttributes, {}, {}> & MessageAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
