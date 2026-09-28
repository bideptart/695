import { Schema } from "mongoose";
import { IDisposition } from "./interfaces/IDisposition";

export const DispositionSchema: Schema<IDisposition> = new Schema(
    {

        company_uuid: {
            type: String,
            default: null,
        },
        siteId: {
            type: String,
            default: null,
        },
        client_uuid: {
            type: String,
            default: null,
        },
        createdById: {
            type: String,
            required: false,
        },
        createdByName: {
            type: String,
            default: null,
        },
        updatedById: {
            type: String,
            default: null,
        },
        updatedByName: {
            type: String,
            default: null,
        },
        disposition: {
            name: { type: String, required: true },
            //colorCode: { type: String, default: "#000000" },
            description: { type: String, default: "" }
        },
        dispositionType: {
            type: String,
            enum: ["SYSTEM", "AGENT"],
            default: null,
        },
    },
    {
        timestamps: true,
    },
);
DispositionSchema.index({ company_uuid: 1 });

