import { ChatActivity } from "@/models/request/IChatActivityAttributes";
import { Types } from "mongoose";
export interface CreateRequest {
    email: string;
}
export interface StatusUpdate {
    status: string;
    inviteId: string;
}
export interface IChatRequestResponse {
    _id: Types.ObjectId | string;
    from: string;
    to: string;
    fromUUID: string;
    toUUID: string;
    companyId: string;
    status: string;
    invitedAgencyId: string;
    createdAt: Date;
    updatedAt: Date;
}
export interface IActivityList {
    type: ChatActivity;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: boolean;
    };
}
export interface ICreateChannel {
    name: string;
    chatId: string;
    users: Array<any>;
    description: string;
    message: string;
    permissions: Record<string, any>;
    avatar: string;
    privacy_settings: "public" | "private" | "anyone_can_join";
}
export interface IDeleteChannel {
    chatId: string;
    userID: string;
    socketUser: any;
}
