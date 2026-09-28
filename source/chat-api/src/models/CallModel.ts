import { Schema, model } from "mongoose";
import { CallAttributes } from "./request/CallAttributes";

const CallSchema: Schema<CallAttributes> = new Schema(
    {
        chatId: {
            type: String,
            default: null,
        },
        companyUuid: {
            type: String,
            default: null,
        },
        callStatus: {
            type: String, // ringing / connected / missed / reject / ended
            default: null,
        },
        callType: {
            type: String, // audio / video
            default: null,
        },
        messageId: {
            type: String, // audio / video
            default: null,
        },
        siteId: {
            type: String,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

export const CallModel = model<CallAttributes>("Call", CallSchema);