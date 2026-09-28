import { Schema, model } from "mongoose";
import { AdminNotificationAttributes } from "./request/AdminNotificationAttributes";

const AdminNotificationSchema: Schema<AdminNotificationAttributes> = new Schema(
    {
        uuid: {
            type: String,
            default: null,
            trim: true,
        },
        adminNotificationUuid: {
            type: String,
            required: true,
            trim: true,
        },
        domain: {
            type: String,
            default: null,
            trim: true,
        },
        companyUuid: {
            type: String,
            default: null,
            trim: true,
        },
        userUuid: {
            type: String,
            required: true,
            trim: true,
        },
        type: {
            type: String,
            default: "system_update",
            trim: true,
        },
        time: {
            type: Date,
            default: Date.now,
        },
        unread: {
            type: Boolean,
            default: true,
        },
        title: {
            type: String,
            default: null,
            trim: true,
        },
        description: {
            type: String,
            default: null,
            trim: true,
        },
        details: {
            type: Object,
            default: null,
        },
    },
    {
        timestamps: true,
        collection: "admin_notifications",
    },
);

AdminNotificationSchema.index(
    { adminNotificationUuid: 1, userUuid: 1 },
    { unique: true },
);

export const AdminNotificationModel = model<AdminNotificationAttributes>(
    "admin_notification",
    AdminNotificationSchema,
);
