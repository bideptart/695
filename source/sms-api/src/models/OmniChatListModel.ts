import { Schema, model } from "mongoose";
import { IOmniChatListAttributes } from "./request/ISmsAttributes";

const messageListSchema: Schema<IOmniChatListAttributes> = new Schema(
    {
        message: {
            type: String,
            default: null,
        },
        chatId: {
            type: String,
            default: null,
        },
        omniChatId: {
            type: String,
            default: null,
        },
        aiGenerated: {
            type: Boolean,
            default: false,
        },
        direction: {
            type: String,
            default: null,
        },
        messageMimeType: {
            type: String,
            default: 'text',
        },
        senderId: {
            type: String,
            default: null,
        },
        messageId: {
            type: String,
            default: null,
        },
        response: {
            type: Object,
            default: null,
        },
    },
    {
        timestamps: true,
    },
);

export const OmniChatList = model<IOmniChatListAttributes>("omni_chat_list", messageListSchema);


