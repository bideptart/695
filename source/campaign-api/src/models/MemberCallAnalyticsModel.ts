import { Schema } from "mongoose";
import { IMemberCallAnalytics } from "./interfaces/IMemberCallAnalytics";

export const MemberCallAnalyticsSchema: Schema<IMemberCallAnalytics> = new Schema(
    {
        company_uuid: {
            type: String,
            required: true,
        },

        user_uuid: {
            type: String,
            required: true,
        },
        extension: {
            type: String,
             required: true,
        },
       
        totalCalls: {
            type: Number,
            default: 0,
        },
        selfTotalCall: {
            type: Number,
            default: 0,
        },
        selfCallTotalDuration: {
            type: Number,
            default: 0,
        },
        selfTotalAnsweredCall: {
            type: Number,
            default: 0,
        },
        totalCampaignCalls: {
            type: Number,
            default: 0,
        },
        totalCampaignCallDurations: {
            type: Number,
            default: 0,
        },
        totalCampaignAnsweredCalls: {
            type: Number,
            default: 0,
        },
        totalInboundCalls: {
            type: Number,
            default: 0,
        },
        totalInboundCallDurations: {
            type: Number,
            default: 0,
        },

        totalVoicemails: {
            type: Number,
            default: 0,
        },
        totalMissedCalls: {
            type: Number,
            default: 0,
        }
       },
    {
        timestamps: true,
    },
);
MemberCallAnalyticsSchema.index({ user_uuid: 1 });
MemberCallAnalyticsSchema.index({ company_uuid: 1 });
MemberCallAnalyticsSchema.index({ extension: 1 });



