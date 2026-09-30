import mongoose from "mongoose";
import { IBrandAttributes } from "./request/IBrandAttributes";
export declare const BrandModel: mongoose.Model<IBrandAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IBrandAttributes, {}, {}> & IBrandAttributes & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, any>;
