import mongoose, { Schema } from "mongoose";
import { IMeetingAttributes } from "./request/IMeetingAttributes";

export enum MeetingStatus {
  START = "START",
  PENDING = "PENDING",
  COMPLETED = "COMPLETED",
  CANCELED = "CANCELED",
}

export enum MeetingMode {
  CHAT = "CHAT",
  VIDEO = "VIDEO",
  // CALL = "CALL",
  // CALENDAR = "CALENDAR",
  // CAMPAIGN = "CAMPAIGN",
}
export enum MeetingType {
  OPEN = "OPEN",
  PRIVATE = "PRIVATE",
  SCHEDULED = "SCHEDULED",
  INSTANT = "INSTANT",
  PERMANENT = "PERMANENT",
  CHAT = "CHAT",
}
// mongoose.set("debug", true); // Enables query logging
const MeetingSchema: Schema<IMeetingAttributes> = new mongoose.Schema(
  {
    meetingId: { type: String, required: true }, // Unique identifier
    eventCalendarId: { type: String, required: false },
    companyId: { type: String, default: null },
    siteId: { type: String, default: null },
    createdById: { type: String, default: null }, // Reference to user
    name: { type: String, default: null },
    description: { type: String, default: null },
    status: {
      type: String,
      enum: MeetingStatus, // Start, Previous, Completed, Cancelled
      default: MeetingStatus.PENDING,
    },
    mode: {
      type: String,
      enum: MeetingMode, // Start, Previous, Completed, Cancelled
      default: MeetingMode.VIDEO,
    },
    type: {
      type: String,
      enum: MeetingType,
      default: MeetingType.SCHEDULED,
    },
    timezone: { type: String, default: null },
    duration: { type: Number, default: null },
    startUtc: { type: Date, default: null },
    endUtc: { type: Date, default: null },
    recordingStartUtc: { type: Date, default: null },
    recordingEndUtc: { type: Date, default: null },
    password: { type: String, default: null },
    hostName: { type: String, default: null },
    allowHost: { type: String, enum: ["Y", "N"], default: "Y" },
    isHostJoined: { type: Boolean, default: false },
    recordingFileName: { type: String, default: null },
    privateLink: { type: String, default: null },
    googleEventId: { type: String, default: null },
    outlookEventId: { type: String, default: null },
    hubspotEventId: { type: String, default: null },
    zohoEventId: { type: String, default: null },
    reminderStatus: { type: Boolean, default: false },
    reminder: { type: Boolean, default: false },
    reminderMode: { type: [String], default: [] },
    fileName: { type: String, default: null },
    fileUrl: { type: String, default: null },
    feedback: { type: [Object], default: [] },
    sessionId: { type: String, default: null },
  },
  {
    timestamps: true,
  },
);

export const Meeting = mongoose.model("meeting", MeetingSchema);
