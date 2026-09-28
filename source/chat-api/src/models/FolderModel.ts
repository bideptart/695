import { Schema, model } from "mongoose";
import { FolderAttributes } from "./request/FolderAttributes";

const FolderAttachmentSchema = new Schema(
  {
    messageId: {
      type: String,
      default: "",
    },
    name: {
      type: String,
      default: "",
    },
    filename: {
      type: String,
      default: "",
    },
    type: {
      type: String,
      default: "",
    },
    size: {
      type: Number,
      default: 0,
    },
    isPinned: {
      type: String,
      default: "",
    },
  },
  { _id: false },
);

const FolderSchema: Schema<FolderAttributes> = new Schema(
  {
    folderName: {
      type: String,
    },
    chatId: {
      type: String,
    },
    creatorId: {
      type: String,
    },
    receiverId: {
      type: [String],
    },
    attachments: {
      type: [FolderAttachmentSchema],
      default: [],
    },
    metaData: {
      type: Object,
    },
    isPinned: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

export const FolderModel = model<FolderAttributes>("folder", FolderSchema);
