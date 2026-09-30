import { SMSDoc } from "@/interfaces/SmsInterface";
export declare class SmsRepository {
    static pushInboundSMS(doc: SMSDoc): Promise<any>;
    static notificationSend(doc: any): Promise<any>;
}
