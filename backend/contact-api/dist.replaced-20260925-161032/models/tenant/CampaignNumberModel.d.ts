import { Schema, Document } from "mongoose";
import { ICampaignNumberAttributes } from "../request/tenant/ICampaignNumberAttributes";
export declare const CampaignNumberSchema: Schema<ICampaignNumberAttributes>;
export declare const CampaignNumber: import("mongoose").Model<ICampaignNumberAttributes, {}, {}, {}, Document<unknown, {}, ICampaignNumberAttributes, {}, {}> & ICampaignNumberAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
