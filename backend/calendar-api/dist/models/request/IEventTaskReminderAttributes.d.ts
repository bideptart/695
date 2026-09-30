import { Types } from "mongoose";
export interface IEventTaskReminderAttributes {
    _id: Types.ObjectId;
    eventTaskId: Types.ObjectId;
    userUuid: string;
    createdAt: Date;
    updatedAt: Date;
}
