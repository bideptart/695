import { IDeleteNotification } from "@/interfaces/SmsInterface";
export declare class NotificationRepository {
    static notificationUnreadCount(doc: any): Promise<any>;
    static omniChannelUnreadSummary(doc: {
        uuid: string;
    }): Promise<any>;
    static notificationList(doc: {
        uuid: string;
    }): Promise<any>;
    static notificationStatus(doc: {
        uuid: string;
        id: any;
        type: string | null;
        didNumber: Array<any>;
    }): Promise<any>;
    static deleteNotification(doc: IDeleteNotification): Promise<any>;
}
