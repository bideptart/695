import mongoose from "mongoose";
import { IMeetingAttributes } from "./request/IMeetingAttributes";
export declare enum MeetingStatus {
    START = "START",
    PENDING = "PENDING",
    COMPLETED = "COMPLETED",
    CANCELED = "CANCELED"
}
export declare enum MeetingMode {
    CHAT = "CHAT",
    VIDEO = "VIDEO"
}
export declare enum MeetingType {
    OPEN = "OPEN",
    PRIVATE = "PRIVATE",
    SCHEDULED = "SCHEDULED",
    INSTANT = "INSTANT",
    PERMANENT = "PERMANENT",
    CHAT = "CHAT"
}
export declare const Meeting: mongoose.Model<IMeetingAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IMeetingAttributes, {}, mongoose.DefaultSchemaOptions> & IMeetingAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<IMeetingAttributes, mongoose.Model<IMeetingAttributes, any, any, any, mongoose.Document<unknown, any, IMeetingAttributes, any, {}> & IMeetingAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IMeetingAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<IMeetingAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IMeetingAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
