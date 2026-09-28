import mongoose, { Schema } from "mongoose";

export const createChat = new mongoose.Schema(
  {
    chatId: {
      type: String,
    },
    companyUuid: {
      type: String,
    },
    name: {
      type: String,
    },
    description: {
      type: String,
    },
    isConnected: {
      type: Boolean,
      defaultValue: false
    },
    isGroupChat: {
      type: Boolean,
    },
    isHidden: {
      type: [String],
    },
    siteId: {
      type: String,
      default: null,
    },
    favoriteChats: {
      type: [String],
    },
    users: {
      type: Array,
      required: true,
    },
    metaData: {
      type: Object,
    },
  },
  { timestamps: true }
);

export const ChatModel = mongoose.model("chats", createChat);
