import mongoose from "mongoose";
import { ICampaignAttributes } from "./request/ICampaignAttributes";
export declare const Campaign: mongoose.Model<ICampaignAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ICampaignAttributes, {}, {}> & ICampaignAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
