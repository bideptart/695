import mongoose, { Schema, model } from "mongoose";
import {
  IEvent,
  IPoll,
  ISeenBy,
  ITask,
  MessageAttributes,
  messageType,
  PollOption,
} from "./request/MessageAttributes";

const SeenBySchema = new Schema<ISeenBy>(
  {
    userId: { type: String, required: true, index: true },
    seenAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const pollOptionSchema = new Schema<PollOption>(
  {
    id: { type: String, required: true },
    text: { type: String, required: true },
    votes: { type: [String], default: [] },
  },
  { _id: false },
);

const pollSchema = new Schema<IPoll>(
  {
    question: { type: String, required: true },
    options: { type: [pollOptionSchema], required: true, default: [] },
    isMultipleChoice: { type: Boolean, default: false },
  },
  { _id: false },
);

export enum eventStatus {
  START = "START",
  PENDING = "PENDING",
  COMPLETED = "COMPLETED",
  CANCELED = "CANCELED",
}

const eventStatusValues = Object.values(eventStatus);

const eventSchema = new Schema<IEvent>(
  {
    meetingId: { type: String, required: true },
    name: { type: String, required: true },
    duration: { type: Number, required: true },
    startTime: { type: String, required: true },
    timezone: { type: String, required: true },
    status: {
      type: String,
      enum: eventStatusValues,
      default: eventStatus.PENDING,
      set: (status?: string) => status?.toUpperCase(),
    },
  },
  { _id: false },
);

const taskSchema = new Schema<ITask>(
  {
    taskId: { type: String, required: true },
    name: { type: String, required: true },
    startTime: { type: String, required: true },
    timezone: { type: String, required: true },
  },
  { _id: false },
);

const MessageSchema: Schema<MessageAttributes> = new Schema(
  {
    chatId: { type: String, default: null },
    message: { type: Schema.Types.Mixed, default: null },
    senderId: { type: String, default: null },
    threadId: { type: String, default: null },
    parentMsgId: { type: String, default: null },
    isParentThread: { type: Boolean, default: false },
    isPinned: { type: String, default: null },
    receiverId: { type: [String], default: [] },
    isHidden: { type: [String], default: [] },
    messageId: { type: String, default: null },
    attachments: { type: [{ type: Schema.Types.Mixed }], default: [] },
    gif: { type: Schema.Types.Mixed, default: null },
    poll: pollSchema,
    event: eventSchema,
    task: taskSchema,
    isDeleted: { type: Boolean, default: false },
    isEdited: { type: Boolean, default: false },
    isForwarded: { type: Boolean, default: false },
    isReplied: { type: Boolean, default: false },
    replyOf: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "chat_message",
      default: null,
    },
    reactions: { type: Object },
    messageType: {
      type: String,
      enum: messageType,
      default: messageType.message,
    },
    callType: { type: String, enum: ["audio", "video"], default: null },
    alertContent: { type: Object, default: {} },
    metaData: { type: Object },
    threadReplyCount: { type: Number, default: 0 },
    meetLogId: { type: Schema.Types.ObjectId },
    seenBy: {
      type: [SeenBySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

MessageSchema.index(
  { messageId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      messageId: { $type: "string", $gt: "" },
    },
  },
);

export const MessageModel = model<MessageAttributes>(
  "chat_message",
  MessageSchema,
);
