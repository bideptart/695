import mongoose, { Schema, model } from "mongoose";
import { IOmniDidListAttributes } from "./request/ISmsAttributes";

const metaDataSchema = new mongoose.Schema({
    lastMessage: { type: String },
    timestamp: { type: Date },
    direction: { type: String },
});

const SmsListSchema: Schema<IOmniDidListAttributes> = new Schema(
    {
        to: {
            type: String,
            default: null,
        },
        from: {
            type: String,
            default: null,
        },
        toName: {
            type: String,
            default: null,
        },
        fromName: {
            type: String,
            default: null,
        },
        chatId: {
            type: String,
            default: null,
        },
        aiSessionId: {
            type: String,
            default: null,
        },
        omniChatId: {
            type: String,
            default: null,
        },
        companyId: {
            type: String,
            default: null,
        },
        siteId: {
            type: String,
            default: null,
        },
        providerType: {
            type: String,
            default: null
        },
        users: {
            type: [String],
            default: [],
        },
        metaData: { type: metaDataSchema, required: true },
    },
    {
        timestamps: true,
    },
);

export const OmniDidList = model<IOmniDidListAttributes>("omni_did_list", SmsListSchema);


