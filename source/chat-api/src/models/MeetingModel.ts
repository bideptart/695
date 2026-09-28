import { Schema, model } from "mongoose";
import { IMeetingAttributes, MeetingStatus, MeetingType } from "./request/IMeetingAttributes";

const MeetingSchema: Schema<IMeetingAttributes> = new Schema(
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
        name: {
            type: String,
            default: null
        },
        type: {
            type: String,
            enum: MeetingType,
            default: MeetingType.INSTANT,
        },
        duration: {
            type: Number,
            default: null
        },
        startTime: {
            type: Date,
            default: null
        },
        startUtc: {
            type: Date,
            default: null
        },
        endTime: {
            type: Date,
            default: null
        },
        endUtc: {
            type: Date,
            default: null
        },
        timezone: {
            type: String,
            default: null
        },
        password: {
            type: String,
            default: null
        },
        hostName: {
            type: String,
            default: null
        },
        allowHost: {
            type: String,
            enum: ["Y", "N"],
            default: "Y"
        },
        isHostJoined: {
            type: Boolean,
            default: false
        },
        recordingFileName: {
            type: String,
            default: null
        },
        privateLink: {
            type: String,
            default: null
        },
        eventCalendarId: {
            type: String,
            // required: true
            default: null
        },
        googleEventId: {
            type: String,
            default: null
        },
        outlookEventId: {
            type: String,
            default: null
        },
        hubSpotEventId: {
            type: String,
            default: null
        },
        zohoEventId: {
            type: String,
            default: null
        },
        reminderStatus: {
            type: Boolean,
            default: false
        },
        status: {
            type: String,
            enum: MeetingStatus,
            default: MeetingStatus.PENDING,
        },
    },
    {
        timestamps: true,
    }
);

export const Meeting = model<IMeetingAttributes>("meeting", MeetingSchema);
