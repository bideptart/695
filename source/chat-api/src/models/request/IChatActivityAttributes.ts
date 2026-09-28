import { Document, Types } from "mongoose";

export enum ChatActivity {
    ALL = "ALL",
    REQUEST = "REQUEST",
    MENTION = "MENTION",
    MEETING = "MEETING"
}

export interface IChatActivityAttributes {
    _id: Types.ObjectId | string;
    chatId: string;
    fromUUID: string;
    toUUID: string;
    type: ChatActivity,
    companyId: string;
    activity: object,
    unread: boolean,
    createdAt: Date,
    updatedAt: Date,
}