import { Schema, model, Document } from "mongoose";
import { IDncNumber } from "../request/tenant/IDncNumber";

export const DncNumberSchema: Schema<IDncNumber> = new Schema(
    {
        company_uuid: {
            type: String,
            required: false,
        },
        createdById: {
            type: String,
            required: true,
        },
        // contactId: {
        //     type: Schema.Types.ObjectId,
        //     required: true
        // },
        name: {
            type: String,
            required: true,
        },
        email: {
            type: String,
            required: false,
            default: null
        },
        phone: {
            type: String,
            required: true,
        },
        type: {
            type: String,
            enum: ['SYSTEM', 'PERSONAL'],
            default: "PERSONAL",
        },
    },
    {
        timestamps: true,
    }
);
