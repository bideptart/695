import mongoose from "mongoose";
import { ILiveCall } from "./interfaces/ILiveCall";
export declare const LiveCallSchema: mongoose.Schema<ILiveCall, mongoose.Model<ILiveCall, any, any, any, mongoose.Document<unknown, any, ILiveCall, any, {}> & ILiveCall & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, ILiveCall, mongoose.Document<unknown, {}, mongoose.FlatRecord<ILiveCall>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<ILiveCall> & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}>;
