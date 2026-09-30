import mongoose from "mongoose";
import { ChatAttributes } from "./request/ChatAttributes";
export declare const ChatModel: mongoose.Model<ChatAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ChatAttributes, {}, {}> & ChatAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
