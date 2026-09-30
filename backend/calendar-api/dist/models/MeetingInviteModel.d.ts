import mongoose from "mongoose";
import { IMeetingInviteAttributes } from "./request/IMeetingInviteAttributes";
export declare const MeetingInvite: mongoose.Model<IMeetingInviteAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IMeetingInviteAttributes, {}, mongoose.DefaultSchemaOptions> & IMeetingInviteAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<IMeetingInviteAttributes, mongoose.Model<IMeetingInviteAttributes, any, any, any, mongoose.Document<unknown, any, IMeetingInviteAttributes, any, {}> & IMeetingInviteAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IMeetingInviteAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<IMeetingInviteAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IMeetingInviteAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
