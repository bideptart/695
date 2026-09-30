import mongoose from "mongoose";
import { IResellerAttributes } from "./request/IResellerAttributes";
export declare const ResellerModel: mongoose.Model<IResellerAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IResellerAttributes, {}, {}> & IResellerAttributes & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, any>;
