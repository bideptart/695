import mongoose, { Schema } from "mongoose";
import {
  IMeetingInviteAttributes,
  MeetJoineeTypes,
} from "./request/IMeetingInviteAttributes";
// mongoose.set("debug", true); // Enables query logging

const MeetingInviteSchema: Schema<IMeetingInviteAttributes> =
  new mongoose.Schema(
    {
      meetingId: { type: String, required: true }, // Unique identifier
      companyId: { type: String, default: null },
      siteId: { type: String, default: null },
      contactUuid: { type: String, default: null },
      user_detail: [
        {
          userId: { type: String, default: null },
          name: { type: String, default: null },
          email: { type: String, default: null },
          extension: { type: String, default: null },
          type: {
            type: String,
            enum: MeetJoineeTypes,
            default: MeetJoineeTypes.USER,
          },
          joinStatus: { type: String, enum: ["YES", "NO"], default: "NO" },
          meetJoined: { type: Boolean, default: false },
          invited: { type: Boolean, default: false },
          source: {
            type: String,
            enum: ["INTERNAL", "EXTERNAL"],
            default: "INTERNAL",
          },
          hash: { type: String, default: null },
          sessionId: { type: String, default: null },
        },
      ],
    },
    {
      timestamps: true,
    },
  );

export const MeetingInvite = mongoose.model(
  "meeting_invite",
  MeetingInviteSchema,
);
