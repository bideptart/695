import mongoose from "mongoose";
import { ChatBotRequestAttributes } from "./request/ChatBotRequestAttributes";
export declare const ChatBotRequestModel: mongoose.Model<ChatBotRequestAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ChatBotRequestAttributes, {}, {}> & ChatBotRequestAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
