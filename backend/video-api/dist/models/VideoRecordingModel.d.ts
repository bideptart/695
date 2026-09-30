import mongoose from "mongoose";
import { IVideoRecordingAttributes } from "./request/IVideoRecordingAttributes";
export declare const VideoRecording: mongoose.Model<IVideoRecordingAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IVideoRecordingAttributes, {}, mongoose.DefaultSchemaOptions> & IVideoRecordingAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<IVideoRecordingAttributes, mongoose.Model<IVideoRecordingAttributes, any, any, any, mongoose.Document<unknown, any, IVideoRecordingAttributes, any, {}> & IVideoRecordingAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IVideoRecordingAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<IVideoRecordingAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IVideoRecordingAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
