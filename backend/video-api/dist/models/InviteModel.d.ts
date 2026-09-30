import mongoose from "mongoose";
export declare const Meeting: mongoose.Model<{
    uuid: string;
    name?: string;
    email?: string;
    type?: "Member" | "User" | "Contact" | "Other";
    userUuid?: string;
    meeting_uuid?: string;
    phone?: string;
} & mongoose.DefaultTimestampProps, {}, {}, {}, mongoose.Document<unknown, {}, {
    uuid: string;
    name?: string;
    email?: string;
    type?: "Member" | "User" | "Contact" | "Other";
    userUuid?: string;
    meeting_uuid?: string;
    phone?: string;
} & mongoose.DefaultTimestampProps, {}, {
    timestamps: true;
}> & {
    uuid: string;
    name?: string;
    email?: string;
    type?: "Member" | "User" | "Contact" | "Other";
    userUuid?: string;
    meeting_uuid?: string;
    phone?: string;
} & mongoose.DefaultTimestampProps & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
}, {
    uuid: string;
    name?: string;
    email?: string;
    type?: "Member" | "User" | "Contact" | "Other";
    userUuid?: string;
    meeting_uuid?: string;
    phone?: string;
} & mongoose.DefaultTimestampProps, mongoose.Document<unknown, {}, mongoose.FlatRecord<{
    uuid: string;
    name?: string;
    email?: string;
    type?: "Member" | "User" | "Contact" | "Other";
    userUuid?: string;
    meeting_uuid?: string;
    phone?: string;
} & mongoose.DefaultTimestampProps>, {}, mongoose.MergeType<mongoose.DefaultSchemaOptions, {
    timestamps: true;
}>> & mongoose.FlatRecord<{
    uuid: string;
    name?: string;
    email?: string;
    type?: "Member" | "User" | "Contact" | "Other";
    userUuid?: string;
    meeting_uuid?: string;
    phone?: string;
} & mongoose.DefaultTimestampProps> & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>>;
