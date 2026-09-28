import { Schema } from "mongoose";
import { campaignDialMethod } from "./interfaces/ICampaign";
import { ICampaignAnalytics } from "./interfaces/ICampaignAnalytics";

export const CampaignAnalyticsSchema: Schema<ICampaignAnalytics> = new Schema(
    {
        company_uuid: {
            type: String,
            required: false,
        },
        // site_uuid: {
        //     type: Schema.Types.ObjectId,
        //     ref: 'site',
        //     required: false,
        // },
        campaignId: {
            type: Schema.Types.ObjectId,
            ref: 'campaigns',
            required: true,
        },
        type: {
            type: String,
            enum: Object.values(campaignDialMethod),
            default: campaignDialMethod.PREDICTIVE,
        },
        assignedLeads: {
            type: Number,
            default: 0,
        },
        dialedLeads: {
            type: Number,
            default: 0,
        },
        answeredLeads: {
            type: Number,
            default: 0,
        },
        pendingLeads: {
            type: Number,
            default: 0,
        },
        totalCallRescheduled: {
            type: Number,
            default: 0,
        },
        totalCallDuration: {
            type: Number,
            default: 0,
        },
        totalCallNotAnswered: {
            type: Number,
            default: 0,
        },
        totalRetries: {
            type: Number,
            default: 0,
        },
        retriedLeads: {
            type: Number,
            default: 0,
        },
        totalDnc: {
            type: Number,
            default: 0,
        },
        answeredPercentage: {
            type: Number,
            default: 0,
        },
        pendingPercentage: {
            type: Number,
            default: 0,
        },
        rescheduledPercentage: {
            type: Number,
            default: 0,
        },
        notAnsweredPercentage: {
            type: Number,
            default: 0,
        },
        retriesPercentage: {
            type: Number,
            default: 0,
        },
        dncPercentage: {
            type: Number,
            default: 0,
        },
    },
    {
        timestamps: true,
    },
);
CampaignAnalyticsSchema.index({ campaignId: 1 });



