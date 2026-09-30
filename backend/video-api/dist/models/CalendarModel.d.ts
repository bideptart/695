import mongoose from "mongoose";
import { ICalendarAttributes } from "./request/ICalendarAttributes";
export declare const Calendar: mongoose.Model<ICalendarAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ICalendarAttributes, {}, mongoose.DefaultSchemaOptions> & ICalendarAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<ICalendarAttributes, mongoose.Model<ICalendarAttributes, any, any, any, mongoose.Document<unknown, any, ICalendarAttributes, any, {}> & ICalendarAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, ICalendarAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<ICalendarAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<ICalendarAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
