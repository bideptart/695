export declare class NotificationHelper {
    static sendPushNotification(fcmToken: string, payload: {
        title: string;
        body: string;
    }, data?: any): Promise<string>;
    sendTopicNotification(topic: string, title: string, body: string): Promise<string>;
}
