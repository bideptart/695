import { Schema, model, Document } from "mongoose";
import { ICampaignNumberAssignmentAttributes, statusEnum } from "../request/tenant/ICampaignNumberAssignmentAttributes";

export const CampaignNumberAssignmentSchema: Schema<ICampaignNumberAssignmentAttributes> = new Schema(
    {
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
        companyId: {
            type: String,
            required: true,
        },
        contactId: {
            type: Schema.Types.ObjectId,
            required: true
        },
        assignedTo: {
            type: String,
            required: true,
        },
        status: {
            type: String,
            enum: Object.values(statusEnum),
            required: true,
            default: statusEnum.PENDING,
        },
    },
    {
        timestamps: true,
    }
);

export const CampaignNumberAssignment = model<ICampaignNumberAssignmentAttributes>("campaign_number_assignments", CampaignNumberAssignmentSchema);
