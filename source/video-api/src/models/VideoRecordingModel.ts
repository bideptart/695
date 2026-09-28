import mongoose, { Schema } from "mongoose";
import { IVideoRecordingAttributes } from "./request/IVideoRecordingAttributes";

// mongoose.set("debug", true); // Enables query logging
const VideoRecordingSchema: Schema<IVideoRecordingAttributes> =
  new mongoose.Schema(
    {
      meetingId: { type: String, required: true }, // Unique identifier
      companyId: { type: String, default: null },
      siteId: { type: String, default: null },
      createdById: { type: String, default: null }, // Reference to user
      name: { type: String, default: null },
      recordingDuration: { type: String, default: null },
      recordingSize: { type: String, default: null },
      videoSharedBy: { type: Object, default: null },
      sharedVideoReceiverIds: { type: [String], default: [] },
    },
    {
      timestamps: true,
    },
  );

export const VideoRecording = mongoose.model(
  "video_recordings",
  VideoRecordingSchema,
);
