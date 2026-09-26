import { Schema, model, Document } from "mongoose";
import { ICampaignNumberAttributes } from "../request/tenant/ICampaignNumberAttributes";

export const CampaignNumberSchema: Schema<ICampaignNumberAttributes> = new Schema(
    {
        campaignId: {
            type: Schema.Types.ObjectId,
            ref: 'campaigns',
            required: true,
        },
        companyId: {
            type: String,
            required: true,
        },
        createdById: {
            type: String,
            required: true,
        },
        contactId: {
            type: Schema.Types.ObjectId,
            required: true
        },
        contactName: {
            type: String,
            required: true,
        },
        contactEmail: {
            type: String,
            required: false,
            default: null
        },
        contactNumber: {
            type: String,
            required: true,
        },
        contactNumberType: {
            type: String,
            default: null,
        },
        startExecutionDate: {
            type: Date,
            required: false,
            default: Date.now
        },
        requestStatus: {
            type: String,
            enum: [
                'SCHEDULED',
                'IN_PROCESS',
                'PAUSED',
                'CANCELLED',
                'INSUFFICIENT_CREDIT',
                'ERROR',
                'COMPLETED',
                'ATTEMPT_LIMIT_EXHAUSTED',
                'CALLBACK_SCHEDULED',
            ],
            required: false,
            default: 'SCHEDULED'
        },
        sipcallID: {
            type: [Object],
            default: null,
        },
        sipcallDetail: {
            type: [Object],
            default: null,
        },
        disposition: {
            type: Object,
            default: {
                name: null,
                extension: null,
                uuid: null,
                disposition: "No Disposition",
                createdAt: null,
            }
        },
        systemDisposition: {
            type: String,
            default: null
        },
        callStatus: {
            type: String,
            default: null,
        },
        callAgent: {
            type: [Object],
            default: null,
        },
        remainingAttempts: {
            type: Number,
            default: 3
        },
        totalAttempts: {
            type: Number,
            default: 0
        },
        is_dnc: {
            type: Boolean,
            default: false,
        },
        errorResponse: {
            type: String,
            default: null,
        },
        cost: {
            type: String,
            default: '0.00'
        },
    },
    {
        timestamps: true,
    }
);

export const CampaignNumber = model<ICampaignNumberAttributes>("campaign_numbers", CampaignNumberSchema);
