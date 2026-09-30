export interface UserActivityAttributes {
    _id?: string;
    userId: string;
    userUuid: string;
    domain: string;
    sessionId: string;
    socketId: string[];
    callId: string;
    sipCallId: string;
    email: string;
    joinTimestamp: Date;
    leaveTimestamp: Date;
    type: string;
    sessionType: string;
    closureType: string;
    activityItem: any;
    data: any;
    createdAt: Date;
}
