import { Schema, model } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { IUserSessionAttributes } from "./request/IUserSessionAttributes";

const UserSessionSchema: Schema<IUserSessionAttributes> = new Schema(
    {
        uuid: {
            type: String,
            required: true,
            unique: true,
            default: uuidv4,
        },
        userUuid: {
            type: String,
            required: false,
        },
        userId: {
            type: String,
            required: false,
        },
        companyUuid: {
            type: String,
            required: false,
        },
        agencyUuid: {
            type: String,
            required: false,
        },
        siteId: {
            type: String,
            default: null,
        },
        fullName: {
            type: String,
            default: null,
        },
        email: {
            type: String,
            default: null,
        },
        domain: {
            type: String,
            default: null,
        },
        extension: {
            type: String,
            default: null,
        },
        onCall: {
            type: Boolean,
            default: null,
        },
        online: {
            type: Boolean,
            default: null,
        },
        webOnline: {
            type: Boolean,
            default: null,
        },
        mobileOnline: {
            type: Boolean,
            default: null,
        },
        desktopOnline: {
            type: Boolean,
            default: null,
        },
        socketId: {
            type: [String],
            default: null,
        },
        lastCall: {
            type: Date,
            default: null,
        },
        lastSeen: {
            type: Date,
            default: null,
        },
        callId: {
            type: String,
            default: null,
        },
        deviceType: {
            type: String,
            default: null,
        },
        status: {
            type: String,
            default: null,
        },
        timeObj: {
            type: Object,
            default: null,
        }
    },
    {
        timestamps: true,
    },
);

export const UserSession = model<IUserSessionAttributes>("user_session", UserSessionSchema);
