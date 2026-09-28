import { Schema, model, Document } from "mongoose";
import { ISupportTicketAttributes } from "./request/ISupportTicketRequest";

const SupportTicketSchema: Schema<ISupportTicketAttributes> = new Schema(
    {
        uid: {
            type: String,
            default: null,
            trim: true,
        },
        userUuid: {
            type: String,
            default: null,
            trim: true,
        },
        companyUuid: {
            type: String,
            default: null,
            trim: true,
        },
        subject: {
            type: String,
            default: null,
        },
        priority: {
            type: String,
            enum: ['Low', 'Medium', 'High'],
            default: 'Low',
        },
        status: {
            type: String,
            enum: ['New', 'Open', 'Closed', 'Hold', 'Reopen'],
            default: 'New',
        },
    },
    {
        timestamps: true,
    },
);

export const SupportTicket = model<ISupportTicketAttributes>("support_tickets", SupportTicketSchema);


