import mongoose from "mongoose";
import { IMeetParticipantLogAttributes } from "./request/IMeetParticipantLogAttributes";
export declare const MeetParticipantLogModel: mongoose.Model<IMeetParticipantLogAttributes, {}, {}, {}, mongoose.Document<unknown, {}, IMeetParticipantLogAttributes, {}, {}> & IMeetParticipantLogAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
