import { Schema } from "mongoose";
export interface ISharedVideoAttributes {
    _id: string;
    meetingId: string;
    videoRecordingId: Schema.Types.ObjectId;
    senderId: string | null;
    recevierId: string | null;
    senderUserDetail: {
        userId: string;
        firstName?: string | null;
        lastName?: string | null;
        extension?: string | null;
        email?: string | null;
    };
    type?: string | null;
    createdAt: Date;
    updatedAt: Date;
}
export interface ISharedVideoRequest {
    meetingId: string;
    videoRecordingId: string;
    recevierId: [string];
}
