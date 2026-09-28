import mongoose, { Schema, model } from "mongoose";
import { ICampaignEventLogAttributes } from "./request/ICampaignEventLogAttributes";

const CampaignEventLogSchema: Schema<ICampaignEventLogAttributes> = new Schema(
    {
        campaignDetail: {
            type: Object,
            default: {},
        },
        userDetail: {
            type: [Object],
            default: [],
        },
     },
    {
        timestamps: true,
    },
);

export const CampaignEventLogs = model<ICampaignEventLogAttributes>("campaign_event_logs", CampaignEventLogSchema);
