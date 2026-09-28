import mongoose, { Schema } from "mongoose";
const SharedMeetinVideoSchema = new mongoose.Schema(
  {
    meeting_uuid: { type: String, default: null },
    videoRecordingId: {
            type: Schema.Types.ObjectId,
            ref: 'video_recordings',
            required: true,
        },
    senderId: { type: String, default: null }, // Reference to user
    recevierId: { type: String, default: null },
    senderUserDetail:{type:Object,default:null},
    type: { type: String, default: 'SHARED' },
    },
  {
    timestamps: true,
  }
);
export const SharedMeetingVideo = mongoose.model("shared_meeting_video", SharedMeetinVideoSchema);
