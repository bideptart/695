import mongoose from "mongoose";
import { IEventTask } from "./interfaces/IEventTask";
export declare const EventTaskSchema: mongoose.Schema<IEventTask, mongoose.Model<IEventTask, any, any, any, mongoose.Document<unknown, any, IEventTask, any, {}> & IEventTask & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IEventTask, mongoose.Document<unknown, {}, mongoose.FlatRecord<IEventTask>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IEventTask> & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
