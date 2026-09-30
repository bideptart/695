import mongoose from "mongoose";
import { IOmniDidListAttributes } from "./request/ISmsAttributes";
export declare const OmniDidList: mongoose.Model<IOmniDidListAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IOmniDidListAttributes, {}, {}> & IOmniDidListAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
