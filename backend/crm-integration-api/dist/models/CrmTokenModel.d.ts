import mongoose from "mongoose";
import { ICrmTokenAttributes } from "./request/ICrmTokenAttributes";
export declare const CrmTokenModel: mongoose.Model<ICrmTokenAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ICrmTokenAttributes, {}, {}> & ICrmTokenAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
