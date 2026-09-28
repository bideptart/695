import mongoose, { Schema } from "mongoose";
import { IEventTaskAttributes } from "./request/IEventTaskAttributes";

mongoose.set("debug", false);
const EventTaskSchema: Schema<IEventTaskAttributes> = new mongoose.Schema(
  {
    companyId: { type: String, default: null },
    siteId: { type: String, default: null },
    createdById: { type: String, default: null },
    name: { type: String, default: null },
    startTime: { type: Date, default: null },
    startTimeUtc: { type: Date, default: null },
    endTime: { type: Date, default: null },
    endTimeUtc: { type: Date, default: null },
    timeRange: { type: Number, default: null },
    description: { type: String, default: null },
    category: { type: String, enum: ["EVENT", "TASK"], default: "EVENT" },
    source: { type: String, enum: ["CONTACT", "LEAD"], default: "CONTACT" },
    mode: { type: String, enum: ["CHAT", "CALL", "CALENDAR", "VIDEO", "CAMPAIGN"] },
    callerId: { type: String, default: null },
    didNumber: { type: String, default: null },
    sipCallId: { type: String, default: null },
    contactId: { type: String, default: null },
    reminder: { type: Boolean, default: false },
    assignTo: { type: [Object], default: [] },
    timezone: { type: String, default: null },
    duration: { type: Number, default: null },
    meetingId: { type: String, default: null },
    reminderStatus: { type: String, enum: ["PENDING", "SENT",], default: "PENDING" },
    reminderMode: { type: [String], default: [] },
    status: { type: String, enum: ["not_started", "pending", "completed"] },
    priority: { type: String, enum: ["low", "medium", "high"] },
    repeat: { type: Schema.Types.Mixed, default: {} },
    isDeleted: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

export const EventTask = mongoose.model("event_tasks", EventTaskSchema);
