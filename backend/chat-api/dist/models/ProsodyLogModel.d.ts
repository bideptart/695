import mongoose from "mongoose";
import { IProsodyLogAttributes } from "./request/IProsodyLogAttributes";
export declare const ProsodyLogModel: mongoose.Model<IProsodyLogAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IProsodyLogAttributes, {}, {}> & IProsodyLogAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
