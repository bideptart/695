import { Schema } from "mongoose";
import { ICampaignMemberAnalytics } from "./interfaces/ICampaignMemberAnalytics";
export const CampaignMemberAnalyticsSchema: Schema<ICampaignMemberAnalytics> = new Schema(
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
        user_uuid: {
            type: String,
            required: true,
        },
        campaignId: {
            type: Schema.Types.ObjectId,
            ref: 'campaigns',
            required: true,
        },
        type: {
            type: String,
            enum: ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW'],
            default: null,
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
        dialedPercentage: {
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
CampaignMemberAnalyticsSchema.index({ company_uuid: 1 });



