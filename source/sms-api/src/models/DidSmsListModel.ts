import mongoose, { Schema, model } from "mongoose";
import { IDidSmsListAttributes } from "./request/ISmsAttributes";

const metaDataSchema = new mongoose.Schema({
  lastMessage: { type: String },
  timestamp: { type: Date },
  direction: { type: String },
  messageType: { type: String },
});

const SmsListSchema: Schema<IDidSmsListAttributes> = new Schema(
  {
    to: {
      type: String,
      default: null,
    },
    from: {
      type: String,
      default: null,
    },
    chatId: {
      type: String,
      default: null,
    },
    users: {
      type: [String],
      default: [],
    },
    metaData: { type: metaDataSchema, required: true },
    toContactId: {
      type: String,
      default: null,
    },
    toContactName: {
      type: String,
      default: null,
    },
    fromContactId: {
      type: String,
      default: null,
    },
    fromContactName: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

export const DidSmsListModel = model<IDidSmsListAttributes>(
  "did_sms_list",
  SmsListSchema,
);
