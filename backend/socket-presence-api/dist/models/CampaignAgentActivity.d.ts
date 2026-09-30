import mongoose from "mongoose";
import { ICampaignAgentActivityAttributes } from "./request/ICampaignAgentActivityAttributes";
export declare const CampaignAgentActivity: mongoose.Model<ICampaignAgentActivityAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ICampaignAgentActivityAttributes, {}, {}> & ICampaignAgentActivityAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
