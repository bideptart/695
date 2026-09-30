import mongoose from "mongoose";
import { IEventTaskInviteAttributes } from "./request/IEventTaskInviteAttributes";
export declare const EventTaskInvite: mongoose.Model<IEventTaskInviteAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IEventTaskInviteAttributes, {}, mongoose.DefaultSchemaOptions> & IEventTaskInviteAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<IEventTaskInviteAttributes, mongoose.Model<IEventTaskInviteAttributes, any, any, any, mongoose.Document<unknown, any, IEventTaskInviteAttributes, any, {}> & IEventTaskInviteAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IEventTaskInviteAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<IEventTaskInviteAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IEventTaskInviteAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
