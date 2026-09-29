import { Schema, model, Document } from "mongoose";
import { IDncNumber } from "./interfaces/IDncNumber";

export const DncNumberSchema: Schema<IDncNumber> = new Schema(
    {
        company_uuid: {
            type: String,
            required: false,
            default: null,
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
        // Optional: the entry lapses on this day. Null/unset means permanent.
        expires_at: {
            type: Date,
            required: false,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

DncNumberSchema.index(
    { company_uuid: 1, phone: 1 },
    { unique: true, name: "uniq_dnc_company_phone" },
);
