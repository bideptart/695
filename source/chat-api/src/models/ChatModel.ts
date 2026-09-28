import mongoose, { Schema, model } from "mongoose";
import { ChatAttributes, groupType } from "./request/ChatAttributes";
import { object } from "joi";

const ChatSchema: Schema<ChatAttributes> = new Schema(
  {
    chatId: { type: String },
    admins: { type: [String], default: [] },
    subAdmins: { type: [String], default: [] },
    companyUuid: { type: String },
    name: { type: String },
    avatar: { type: String, default: null },
    description: { type: String },
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "chat_message",
      default: null,
    },
    isGroupChat: { type: Boolean },
    groupType: {
      type: String,
      enum: groupType,
      default: groupType.CHAT,
    },
    contextId: { type: String, default: null },
    isHidden: { type: [String], default: [] },
    isMuted: { type: [String], default: [] },
    isDeleted: { type: Boolean, default: false },
    siteId: { type: String, default: null },
    favoriteChats: { type: [String], default: [] },
    users: {
      type: [
        {
          uuid: { type: String },
          crm_uuid: { type: String },
          email: { type: String },
          name: { type: String },
          agencyName: { type: String },
          agencyId: { type: String },
          requestedBy: { type: String },
          inviteStatus: { type: String },
          extension: { type: String },
          invite: { type: String },
          unreadMsg: { type: Number, default: 0 },
          callStatus: { type: String, default: "idle" },
          jid: { type: [String], default: [] },
          isGuest: { type: Boolean, default: false },
          isWaiting: { type: Boolean, default: false },
          data: { type: Object, default: {} },
        },
      ],
      default: null,
    },
    metaData: { type: Object },
    meetMetadata: { type: Object },
    permissions: { type: Object },
    privacy_settings: {
      type: String,
      enum: ["public", "private", "anyone_can_join"],
      default: "private",
    },
    isEnded: { type: Boolean, default: false },
    endedAt: { type: Date, default: null },
    endedBy: { type: String, default: null },
  },
  {
    timestamps: true,
  },
);

export const ChatModel = model<ChatAttributes>("chat", ChatSchema);
