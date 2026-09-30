import mongoose from "mongoose";
import { IEventTaskReminderAttributes } from "./request/IEventTaskReminderAttributes";
export declare const EventTaskReminder: mongoose.Model<IEventTaskReminderAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IEventTaskReminderAttributes, {}, mongoose.DefaultSchemaOptions> & IEventTaskReminderAttributes & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, mongoose.Schema<IEventTaskReminderAttributes, mongoose.Model<IEventTaskReminderAttributes, any, any, any, mongoose.Document<unknown, any, IEventTaskReminderAttributes, any, {}> & IEventTaskReminderAttributes & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IEventTaskReminderAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<IEventTaskReminderAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IEventTaskReminderAttributes> & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}>>;
