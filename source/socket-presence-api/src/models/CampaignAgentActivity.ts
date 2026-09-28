import mongoose, { Schema, model } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { ICampaignAgentActivityAttributes } from "./request/ICampaignAgentActivityAttributes";

const CampaignAgentActivitySchema: Schema<ICampaignAgentActivityAttributes> = new Schema(
    {
        userDetail: {
            type: Object,
            default: {},
        },
        campaignId: {
            type: Schema.Types.ObjectId,
            ref: 'campaigns',
            required: true,
        },
        campaignNumberId: {
            type: Schema.Types.ObjectId,
            ref: 'campaign_numbers',
            required: true,
        },
        siteId: {
            type: String,
            default: null,
        },
        contactId: {
            type: Schema.Types.ObjectId,
            required: true
        },
        contactName: {
            type: String,
            required: true,
        },
        contactNumber: {
            type: String,
            required: true,
        },
        contactEmail: {
            type: String,
            required: false,
            default: null
        },
        didNumber: {
            type: String,
            default: null,
        },
        skippingContact: {
            type: Boolean,
            default: false,
        },
        doNothing: {
            type: Boolean,
            default: false,
        },
        callDate: {
            type: Date,
            default: null
        },
        callDuration: {
            type: Number,
            default: 0
        },
        callStatus: {
            type: String,
            default: null,
        },
        isDisposition: {
            type: Boolean,
            default: false,
        },
        disposition: {
            type: Object,
            default: null
        },

        isCallSchedule: {
            type: Boolean,
            default: false,
        },
        callScheduleDate: {
            type: Date,
            default: null
        },
        isCallRetry: {
            type: Boolean,
            default: false,
        },
        callRetryDate: {
            type: Date,
            default: null
        },
        sipCallId: {
            type: String,
            default: null
        },

    },
    {
        timestamps: true,
    },
);

export const CampaignAgentActivity = model<ICampaignAgentActivityAttributes>("campaign_agent_activity", CampaignAgentActivitySchema);
