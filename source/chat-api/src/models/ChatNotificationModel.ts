import { Schema, model } from "mongoose";
import { IChatNotificationAttributes } from "./request/IChatNotificationAttributes";

const ChatNotificationSchema: Schema<IChatNotificationAttributes> = new Schema(
    {
        context: { type: String },
        context_id: { type: String },
        read: { type: Boolean, default: false },
        description: { type: String }
    },
    {
        timestamps: true,
    }
);

export const ChatNotificationModel = model<IChatNotificationAttributes>("chat_notification", ChatNotificationSchema);