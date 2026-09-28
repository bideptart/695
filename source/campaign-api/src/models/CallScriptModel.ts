import { Schema } from "mongoose";
import { ICallScript } from "./interfaces/ICallScript";

export const CallScriptSchema: Schema<ICallScript> = new Schema(
    {
        
        company_uuid: {
            type: String,
            required: false,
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
        name: {
            type: String,
            default: null,
        },
        script: {
            type: Object,
            default: null,
        },
        dialMethod: {
            type: String,
            enum: ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW','QUEUE','CLIENT'],
            default: 'PREVIEW',
        },
    },
    {
        timestamps: true,
    },
);
CallScriptSchema.index({ company_uuid: 1 });
CallScriptSchema.index({ name: 1 });

