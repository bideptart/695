import mongoose from "mongoose";
import { IDidSmsListAttributes } from "./request/ISmsAttributes";
export declare const DidSmsListModel: mongoose.Model<IDidSmsListAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IDidSmsListAttributes, {}, {}> & IDidSmsListAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
