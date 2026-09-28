import mongoose, { Schema, model } from "mongoose";
import { ChatBotRequestAttributes } from "./request/ChatBotRequestAttributes";

const ChatBotRequestSchema: Schema<ChatBotRequestAttributes> = new Schema(
  {
    chatId: { type: String, required: true },
    companyUuid: { type: String, required: true },
    agentId: { type: String, required: true },
    integrationId: { type: String, required: true },
    token: { type: String, required: true },
    email: { type: String },
    phone: { type: String },
    name: { type: String },
    users: [
      {
        _id: false,
        id: { type: String, required: true },
        status: {
          type: String,
          enum: ["pending", "accepted", "declined"],
          default: "pending",
        },
      },
    ],
    data: { type: Object, default: {} },
    status: {
      type: String,
      enum: ["abandoned", "ended", "pending", "accepted"],
      default: "pending",
      required: true,
    },
    acceptedAt: { type: Date, default: null },
    acceptedBy: { type: String, default: null },
    endedAt: { type: Date, default: null },
    endedBy: { type: String, default: null },
  },
  {
    timestamps: true,
  },
);

export const ChatBotRequestModel = model<ChatBotRequestAttributes>(
  "chat_bot_request",
  ChatBotRequestSchema,
);
