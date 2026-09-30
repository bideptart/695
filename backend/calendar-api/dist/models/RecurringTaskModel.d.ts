import mongoose from "mongoose";
import { IRecurringTask } from "./request/IRecurringTaskAttributes";
export declare enum RecurrenceFrequency {
    DAILY = "DAILY",
    WEEKLY = "WEEKLY",
    MONTHLY = "MONTHLY",
    CUSTOM = "CUSTOM"
}
export declare const RecurringTaskModal: mongoose.Model<IRecurringTask, {}, {}, {}, mongoose.Document<unknown, {}, IRecurringTask, {}, mongoose.DefaultSchemaOptions> & IRecurringTask & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, mongoose.Schema<IRecurringTask, mongoose.Model<IRecurringTask, any, any, any, mongoose.Document<unknown, any, IRecurringTask, any, {}> & IRecurringTask & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IRecurringTask, mongoose.Document<unknown, {}, mongoose.FlatRecord<IRecurringTask>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IRecurringTask> & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>>;
