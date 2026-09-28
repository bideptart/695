import mongoose, { Schema } from "mongoose";
import { IMeetingInviteAttributes, MeetJoineeTypes } from "./request/IMeetingInviteAttributes";

const MeetingInviteSchema: Schema<IMeetingInviteAttributes> = new mongoose.Schema(
    {
        meetingId: {
            type: String,
            required: true
        },
        companyId: {
            type: String,
            default: null
        },
        createdById: {
            type: String,
            default: null
        },
        user_detail: [{
            userId: { type: String, default: null },
            name: { type: String, default: null },
            email: { type: String, default: null },
            extension: { type: String, default: null },
            type: { type: String, enum: MeetJoineeTypes, default: MeetJoineeTypes.USER },
            joinStatus: { type: String, enum: ["YES", "NO"], default: "NO" },
            meetJoined: { type: Boolean, default: false },
            source: { type: String, enum: ["INTERNAL", "EXTERNAL"], default: "INTERNAL" },
            hash: { type: String, default: null },
            sessionId: { type: String, default: null }
        }],
    },
    {
        timestamps: true,
    }
);

export const MeetingInvite = mongoose.model("meeting_invite", MeetingInviteSchema);
