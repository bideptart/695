import mongoose from "mongoose";
import { IQueue } from "./request/IQueue";
declare const QueueModel: mongoose.Model<IQueue, {}, {}, {}, mongoose.Document<unknown, {}, IQueue, {}, {}> & IQueue & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>;
export default QueueModel;
