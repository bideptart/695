import { Schema, model } from "mongoose";
import { IContactActivityAttributes } from "../request/tenant/IContactActivityAttributes";

export const contactActivitySchema: Schema<IContactActivityAttributes> = new Schema(
    {
        domain: {
            type: String,
            default: null,
        },
        campaignDetail: {
            type: [Object],
            default: [],
        },
        campaignNumberId: {
            type: String,
            default: null,
        },
        campaignType: {
            type: String,
            default: null,
        },
        type: {
            type: String,
            default: null,
        },
        value: {
            type: String,
            default: null,
        },
        name: {
            type: String,
            default: null,
        },
        phone: {
            type: String,
            default: null,
        },
        direction: {
            type: String,
            enum: ["Inbound", "Outbound"],
            default: null,
        },
        didNumber: {
            type: String,
            default: null,
        },
        didName: {
            type: String,
            default: null,
        },
        time: {
            type: Date,
            default: null,
        },
        status: {
            type: String,
            default: null,
        },
        duration: {
            type: Number,
            default: 0,
        },
        isVoicemail: {
            type: Boolean,
            default: false,
        },
        recordfile: {
            type: String,
            default: null,
        },
        accountcode: {
            type: String,
            default: null,
        },
        extension: {
            type: String,
            default: null,
        },
        sipcallID: {
            type: String,
            default: null,
        },
        callID: {
            type: String,
            default: null,
        },
        contactType: {
            type: String,
            default: null,
        },
        source: {
            type: String,
            enum: ["Contact", "Lead"],
            default: null,
        },
        contactId: {
            type: String,
            default: null,
        },
        category: {
            type: String,
            default: "call",
        },
        callInitiatorOrReceivers: {
            type: [Object],
            default: null,
        },
        members: {
            type: [Object],
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

export const ContactActivity = model<IContactActivityAttributes>("contact_activity", contactActivitySchema);
