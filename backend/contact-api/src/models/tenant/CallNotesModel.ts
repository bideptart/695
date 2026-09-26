import { Schema, model } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { ICallNoteAttributes } from "../request/tenant/ICallNoteAttributes";

export const callNoteSchema: Schema<ICallNoteAttributes> = new Schema(
    {
        uuid: {
            type: String,
            required: true,
            unique: true,
            default: uuidv4,
        },
        companyId: {
            type: String,
            default: null,
        },
        siteId: {
            type: String,
            default: null,
        },
        campaignNumberId: {
            type: String,
            default: null,
        },
        campaignDetail: {
            type: Object,
            default: [],
        },
        contactId: {
            type: String,
            default: null,
        },
        sipcallId: {
            type: String,
            default: null,
        },
        source: {
            type: String,
            enum: ["Contact", "Lead"],
            default: null,
        },
        notes: {
            type: [Object],
            default: [],
        }
    },
    {
        timestamps: true,
    }
);

export const CallNote = model<ICallNoteAttributes>("call_notes", callNoteSchema);


