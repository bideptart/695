import { Schema } from "mongoose";
import { ILead } from "./interfaces/ILead";

export const LeadSchema: Schema<ILead> = new Schema(
    {
        company_uuid: {
            type: String,
            default: null,
            required: false
        },
        createdById: {
            type: String,
            default: null,
            required: false
        },
        createdByName: {
            type: String,
            default: null,
            required: false
        },
        groupId: [{
            type: Schema.Types.ObjectId,
            ref: 'Group',
        }],
        firstName: {
            type: String,
            default: null,
            required: true,
        },
        middleName: {
            type: String,
            default: null,
            required: false
        },
        lastName: {
            type: String,
            default: null,
            required: false
        },
        phone: {
            type: String,
            required: true
        },
        contactNumberType: {
            type: String,
            default: null
        },
        email: {
            type: String,
            required: false,
            default: null
        },
        importantDate: {
            type: String,
            default: null,
            required: false,
        },
        company: {
            type: String,
            default: null,
            required: false,
        },
        website: {
            type: String,
            default: null,
            required: false,
        },
        title: {
            type: String,
            default: null,
            required: false,
        },
        industry: {
            type: String,
            default: null,
            required: false,
        },
        twitter: {
            type: String,
            default: null,
            required: false,
        },
        facebook: {
            type: String,
            default: null,
            required: false,
        },
        linkedin: {
            type: String,
            default: null,
            required: false,
        },
        street: {
            type: String,
            default: null,
            required: false,
        },
        city: {
            type: String,
            default: null,
            required: false,
        },
        state: {
            type: String,
            default: null,
            required: false,
        },
        zipcode: {
            type: String,
            default: null,
            required: false,
        },
        description: {
            type: String,
            default: null,
            required: false,
        },
        country: {
            type: Object,
            default: null,
            required: false,
        },
        address: {
            type: Object,
            default: [],
        },
        socialMedia: {
            type: Object,
            default: null,
        },
        fetchContactWhichCrm: {
            type: String,
            default: null,
        },
        pushContactWhichCrm: {
            type: Object,
            default: null,
        },
        crmLeadInfo: {
            type: Schema.Types.Mixed,
            default: null
        }
    },
    {
        timestamps: true,
    }
);
LeadSchema.index({ company_uuid: 1 });
LeadSchema.index({ phone: 1 });




