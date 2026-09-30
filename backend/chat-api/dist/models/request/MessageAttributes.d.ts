import { Types } from "mongoose";
export interface ISeenBy {
    userId: string;
    seenAt: Date;
}
export interface PollOption {
    id: string;
    text: string;
    votes: string[];
}
export interface IPoll {
    question: string;
    options: PollOption[];
    isMultipleChoice: boolean;
}
export interface IEvent {
    meetingId: string;
    name: string;
    duration: number;
    startTime: String;
    timezone: string;
    status: string;
}
export interface ITask {
    taskId: string;
    name: string;
    startTime: String;
    timezone: string;
}
export interface MessageAttributes {
    _id?: string;
    chatId: string;
    message: any;
    senderId: string;
    threadId: string;
    parentMsgId: string;
    isParentThread: boolean;
    isPinned: string;
    receiverId: string[];
    isHidden: string[];
    messageId: string;
    attachments: any[];
    gif: any;
    poll?: IPoll | null;
    event: IEvent | null;
    task: ITask | null;
    isDeleted: boolean;
    isReplied: boolean;
    replyOf: string | Types.ObjectId;
    isEdited: boolean;
    isForwarded: boolean;
    reactions: Record<string, any>;
    messageType: string;
    callType?: "audio" | "video";
    alertContent: Record<string, any>;
    metaData: Record<string, any>;
    threadReplyCount: number;
    meetLogId: string | Types.ObjectId;
    seenBy: ISeenBy[];
}
export declare enum messageType {
    message = "message",
    meet = "meet",
    recording = "recording",
    prompt = "prompt",
    poll = "poll",
    event = "event",
    task = "task"
}
