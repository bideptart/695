import { Schema, model } from "mongoose";
import { IDidMessageListAttributes } from "./request/ISmsAttributes";
import { object } from "joi";

const messageListSchema: Schema<IDidMessageListAttributes> = new Schema(
  {
    message: {
      type: String,
      default: null,
    },
    chatId: {
      type: String,
      default: null,
    },
    direction: {
      type: String,
      default: null,
    },
    messageMimeType: {
      type: String,
      default: "text",
    },
    mediaUrl: {
      type: String,
      default: null,
    },
    userUuid: {
      type: String,
      default: null,
    },
    senderId: {
      type: String,
      default: null,
    },
    toName: {
      type: String,
      default: null,
    },
    toProfilePic: {
      type: String,
      default: null,
    },
    fromName: {
      type: String,
      default: null,
    },
    fromProfilePic: {
      type: String,
      default: null,
    },
    companyId: {
      type: String,
      default: null,
    },
    messageId: {
      type: String,
      default: null,
    },
    messageCost: {
      type: String,
      default: null,
    },
    messageSegments: {
      type: String,
      default: null,
    },
    chargedSegments: {
      type: String,
      default: null,
    },
    destinationCountry: {
      type: String,
      default: null,
    },
    userDetails: {
      type: JSON,
      default: null,
    },
    dlrStatus: {
      type: String,
      default: "Pending",
    },
    status: {
      type: String,
      default: null,
    },
    delivered_at: {
      type: Date,
      default: null,
    },
    raw_response: {
      type: JSON,
      default: null,
    },

    free_sms_used: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);

export const DidMessageListModel = model<IDidMessageListAttributes>(
  "did_message_list",
  messageListSchema,
);
