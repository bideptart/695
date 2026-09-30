import mongoose from "mongoose";
export declare const SharedMeetingVideo: mongoose.Model<{
    type: string;
    videoRecordingId: mongoose.Types.ObjectId;
    recevierId?: string;
    meeting_uuid?: string;
    senderId?: string;
    senderUserDetail?: any;
} & mongoose.DefaultTimestampProps, {}, {}, {}, mongoose.Document<unknown, {}, {
    type: string;
    videoRecordingId: mongoose.Types.ObjectId;
    recevierId?: string;
    meeting_uuid?: string;
    senderId?: string;
    senderUserDetail?: any;
} & mongoose.DefaultTimestampProps, {}, {
    timestamps: true;
}> & {
    type: string;
    videoRecordingId: mongoose.Types.ObjectId;
    recevierId?: string;
    meeting_uuid?: string;
    senderId?: string;
    senderUserDetail?: any;
} & mongoose.DefaultTimestampProps & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
}, {
    type: string;
    videoRecordingId: mongoose.Types.ObjectId;
    recevierId?: string;
    meeting_uuid?: string;
    senderId?: string;
    senderUserDetail?: any;
} & mongoose.DefaultTimestampProps, mongoose.Document<unknown, {}, mongoose.FlatRecord<{
    type: string;
    videoRecordingId: mongoose.Types.ObjectId;
    recevierId?: string;
    meeting_uuid?: string;
    senderId?: string;
    senderUserDetail?: any;
} & mongoose.DefaultTimestampProps>, {}, mongoose.MergeType<mongoose.DefaultSchemaOptions, {
    timestamps: true;
}>> & mongoose.FlatRecord<{
    type: string;
    videoRecordingId: mongoose.Types.ObjectId;
    recevierId?: string;
    meeting_uuid?: string;
    senderId?: string;
    senderUserDetail?: any;
} & mongoose.DefaultTimestampProps> & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>>;
