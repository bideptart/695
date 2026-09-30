import { Types } from "mongoose";
export interface IMembers {
    id: string;
    uuid: string;
    email: string;
    name: string;
    extension: string;
    agencyName: string;
    agencyId: string;
    requestedBy: string;
    inviteStatus: string;
    invite: string | Types.ObjectId;
    callStatus: string;
    jid: string[];
    isGuest: boolean;
    isWaiting: boolean;
    data: Record<string, any>;
}
export interface ChatAttributes {
    _id?: string;
    chatId: string;
    admins: string[];
    subAdmins: string[];
    companyUuid: string;
    name: string;
    avatar: string;
    description: string;
    lastMessage: Types.ObjectId;
    isGroupChat: boolean;
    groupType: "CHAT" | "MEETING" | "EVENT";
    contextId: string;
    isHidden: string[];
    isMuted: string[];
    isDeleted: boolean;
    siteId: string;
    favoriteChats: string[];
    users: [IMembers];
    metaData: Record<string, any>;
    meetMetadata: Record<string, any>;
    permissions: Record<string, any>;
    privacy_settings: "public" | "private" | "anyone_can_join";
    isEnded: boolean;
    endedAt: Date | null;
    endedBy: string | null;
}
export declare enum groupType {
    CHAT = "CHAT",
    CHANNEL = "CHANNEL",
    MEETING = "MEETING",
    EVENT = "EVENT",
    AI = "AI"
}
