import { IEmailSend, INormalNotificationRequest, INotificationRequest, ISendEmailNotificationRequest } from "@/interfaces/INotificationRequest";
export declare class NotificationRepository {
    static pushNotification(request: INotificationRequest): Promise<any>;
    static normalPushNotification(request: INormalNotificationRequest): Promise<any>;
    static sendEmail(request: IEmailSend): Promise<any>;
    static sendEmailNotification(request: ISendEmailNotificationRequest): Promise<any>;
}
