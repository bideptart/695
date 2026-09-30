import { IVoipNotificationPayload } from "@/interfaces/INotificationRequest";
export declare class NotificationService {
    static tokenFilePath: string;
    static serviceAccountPath: string;
    static pemFilePath: string;
    static sendFcmNotification(deviceToken: string, request: any, sound?: string, type?: string): Promise<any>;
    static sendIosVoipNotification(deviceToken: string, input: IVoipNotificationPayload): Promise<any>;
    static getAccessToken(): Promise<string>;
    static storeToken(token: object): Promise<void>;
    static getStoredToken(): Promise<object | null>;
}
