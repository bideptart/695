import mongoose, { Schema, model } from "mongoose";
import { IMeetParticipantLogAttributes } from "./request/IMeetParticipantLogAttributes";

const MeetParticipantLogSchema: Schema<IMeetParticipantLogAttributes> = new Schema(
    {
        meetLogId: { type: Schema.Types.ObjectId },
        chatId: { type: String },
        userUuid: { type: String },
        jid: { type: String },
        startAt: { type: Date, default: Date.now },
        endAt: { type: Date }
    },
    {
        timestamps: true,
    }
);

export const MeetParticipantLogModel = model<IMeetParticipantLogAttributes>("meet_participant_log", MeetParticipantLogSchema);