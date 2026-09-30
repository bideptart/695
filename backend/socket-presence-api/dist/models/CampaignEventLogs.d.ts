import mongoose from "mongoose";
import { ICampaignEventLogAttributes } from "./request/ICampaignEventLogAttributes";
export declare const CampaignEventLogs: mongoose.Model<ICampaignEventLogAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ICampaignEventLogAttributes, {}, {}> & ICampaignEventLogAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
