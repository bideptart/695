export interface INotificationRequest {
    domain: string;
    extension: string;
    callerId: string;
    type: string;
    source: string;
    user?: any;
}
