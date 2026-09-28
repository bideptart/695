import { Schema, model } from "mongoose";
import { AdminNotificationDeliveryAttributes } from "./request/AdminNotificationDeliveryAttributes";

const AdminNotificationDeliverySchema: Schema<AdminNotificationDeliveryAttributes> = new Schema(
    {
        adminNotificationUuid: {
            type: String,
            required: true,
            trim: true,
        },
        companyUuid: {
            type: String,
            required: true,
            trim: true,
        },
        companyDomain: {
            type: String,
            default: null,
            trim: true,
        },
        role: {
            type: String,
            default: "GLOBAL",
            trim: true,
        },
    },
    {
        timestamps: true,
        collection: "admin_notification_deliveries",
    },
);

AdminNotificationDeliverySchema.index(
    { adminNotificationUuid: 1, companyUuid: 1 },
    { unique: true },
);

export const AdminNotificationDeliveryModel = model<AdminNotificationDeliveryAttributes>(
    "admin_notification_delivery",
    AdminNotificationDeliverySchema,
);
