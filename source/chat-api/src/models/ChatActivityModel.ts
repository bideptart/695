import { model, Schema } from "mongoose";
import { ChatActivity, IChatActivityAttributes } from "./request/IChatActivityAttributes";

const ChatActivitySchema = new Schema<IChatActivityAttributes>({
    fromUUID: { type: String, default: null },
    toUUID: { type: String, default: null },
    companyId: { type: String, default: null },
    type: { type: String, enum: ChatActivity, default: null },
    chatId: { type: String, default: null },
    activity: { type: Object, ref: "chats", default: null },
    unread: { type: Boolean, default: true },
}, { timestamps: true });

export const ChatActivities = model<IChatActivityAttributes>("chat_activities", ChatActivitySchema);
