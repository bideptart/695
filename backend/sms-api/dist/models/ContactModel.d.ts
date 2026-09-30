import mongoose from "mongoose";
import { IContactAttributes } from "./request/IContactAttributes";
export declare const ContactModel: mongoose.Model<IContactAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IContactAttributes, {}, {}> & IContactAttributes & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, any>;
