import mongoose from "mongoose";
import { IEventTaskAttributes } from "./request/IEventTaskAttributes";
export declare const EventTask: mongoose.Model<IEventTaskAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IEventTaskAttributes, {}, mongoose.DefaultSchemaOptions> & IEventTaskAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<IEventTaskAttributes, mongoose.Model<IEventTaskAttributes, any, any, any, mongoose.Document<unknown, any, IEventTaskAttributes, any, {}> & IEventTaskAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IEventTaskAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<IEventTaskAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IEventTaskAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
