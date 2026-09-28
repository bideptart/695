import mongoose, { Schema, model } from "mongoose";
import { IMeetLogAttributes } from "./request/IMeetLogAttributes";

const MeetLogSchema: Schema<IMeetLogAttributes> = new Schema(
    {
        chatId: { type: String },
        isActive: { type: Boolean, default: true },
        startAt: { type: Date, default: Date.now },
        endAt: { type: Date }
    },
    {
        timestamps: true,
    }
);

export const MeetLogModel = model<IMeetLogAttributes>("meet_log", MeetLogSchema);