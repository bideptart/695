import mongoose from "mongoose";
import { ILiveCall } from "./request/ILiveCall";
declare const LiveCallModel: mongoose.Model<ILiveCall, {}, {}, {}, mongoose.Document<unknown, {}, ILiveCall, {}, {}> & ILiveCall & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>;
export default LiveCallModel;
