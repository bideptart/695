import { Types } from "mongoose";
export interface IMeetParticipantLogAttributes {
    _id?: string;
    meetLogId: string | Types.ObjectId;
    chatId: string;
    userUuid: string;
    jid: string;
    startAt: Date;
    endAt?: Date;
}
