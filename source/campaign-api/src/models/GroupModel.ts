import { Schema } from "mongoose";
import { IGroup } from "./interfaces/IGroup";

const GroupAuditUserSchema = new Schema(
    {
        user_uuid: {
            type: String,
            default: null,
        },
        company_uuid: {
            type: String,
            default: null,
        },
        name: {
            type: String,
            default: null,
        },
        extension: {
            type: String,
            default: null,
        },
    },
    {
        _id: false,
    }
);

export const GroupSchema: Schema<IGroup> = new Schema(
    {
        name: {
            type: String,
            required: true,
        },
        company_uuid: {
            type: String,
            required: false,
        },
        createdById: {
            type: String,
            required: false,
        },
        createdByName: {
            type: String,
            required: false,
        },
        createdBy: {
            type: GroupAuditUserSchema,
            default: null,
        },
        updatedBy: {
            type: GroupAuditUserSchema,
            default: null,
        },
        leadCount: {
            type: Number,
            required: false,
            default: 0
        }
    },
    {
        timestamps: true,
    }
);
GroupSchema.index({ company_uuid: 1 });



