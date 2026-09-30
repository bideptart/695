import mongoose from "mongoose";
import { IMeetLogAttributes } from "./request/IMeetLogAttributes";
export declare const MeetLogModel: mongoose.Model<IMeetLogAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IMeetLogAttributes, {}, {}> & IMeetLogAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
