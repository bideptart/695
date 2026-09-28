import { Schema, model } from "mongoose";
import { ISmsLogAttributes } from "./request/ISmsAttributes";

const smsLogSchema: Schema<ISmsLogAttributes> = new Schema(
    {
        to: {
            type: String,
            default: null,
        },
        from: {
            type: String,
            default: null,
        },
        message: {
            type: String,
            default: null,
        },
        chatId: {
            type: String,
            default: null,
        },
        direction: {
            type: String,
            default: null,
        },
        userUuid: {
            type: String,
            default: null,
        },
        senderId: {
            type: String,
            default: null,
        },
        companyId: {
            type: String,
            default: null,
        },
        messageId: {
            type: String,
            default: null,
        },
        messageCost: {
            type: String,
            default: null,
        },
        messageSegments: {
            type: String,
            default: null,
        },
        chargedSegments: {
            type: String,
            default: null,
        },
        userDetails: {
            type: JSON,
            default: null,
        },
        destinationCountry: {
            type: String,
            default: null,
        },
        provider: {
            type: String,
            default: null,
        },
        dlrStatus: {
            type: String,
            default: null,
        },
        status: {
            type: String,
            default: null,
        },
        raw_response: {
            type: JSON,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

export const SmsLogModel = model<ISmsLogAttributes>("sms_log", smsLogSchema);
