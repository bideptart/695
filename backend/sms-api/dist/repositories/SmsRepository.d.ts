import { IDeleteSmsRequest, IOverviewStatsRequest, ISmsNotificationRequest, ISmsOmniRequest, ISmsRequest } from "@/interfaces/ISmsRequest";
import { IUser } from "@/RequestWithUser";
export declare class SmsRepository {
    private static ensureCompanyServiceActive;
    private static buildActionContext;
    private static enforceOutboundSecurity;
    private static recordOutboundSecuritySignal;
    private static emitMessagingVelocityAlert;
    private static emitOutboundSmsAlert;
    private static emitSmsFailureAlert;
    static sendSmsByDidww(requestData: ISmsRequest, userData: IUser): Promise<any>;
    private static processQueuedDidwwSms;
    static sendSmsByDidwwLegacy(requestData: ISmsRequest, userData: IUser): Promise<any>;
    static sendSmsByTelnyx(requestData: ISmsRequest, userData: IUser): Promise<any>;
    static smsCompanyList(requestData: any, userData: any): Promise<object>;
    static sendOTP(requestData: ISmsRequest, userData: IUser): Promise<any>;
    static verifyOTP(requestData: any, userData: IUser): Promise<any>;
    static sendSmsByOmni(requestData: ISmsOmniRequest, userData: IUser, aiGeneratedMsg?: boolean): Promise<any>;
    static sendSmsNotificationDidww(requestData: ISmsNotificationRequest): Promise<any>;
    static sendSmsNotificationTelnyx(requestData: ISmsNotificationRequest): Promise<any>;
    static didSmsList(requestData: any, userData: IUser): Promise<object>;
    static didOmniSmsList(requestData: any, userData: any): Promise<object>;
    static smsList(requestData: any, userData: any): Promise<object>;
    static smsListForAdmin(requestData: any, userData: any): Promise<object>;
    static smsOmniList(requestData: any, userData: any): Promise<object>;
    static deleteSmsHistory: (request: IDeleteSmsRequest, userData: IUser) => Promise<object | boolean>;
    static overviewStats(request: IOverviewStatsRequest, userData: IUser): Promise<any>;
    static smsLogs: (request: any, userData: IUser) => Promise<object | boolean>;
    static smsGraph(userData: IUser): Promise<any>;
    static integrateSocialMediaChannel(requestData: any, userData: IUser): Promise<boolean>;
    static omniChannelList(requestData: any, userData: IUser): Promise<object>;
    /**
     * The one message that MUST go out after a STOP: the confirmation. Sent from
     * the number the customer texted, straight to the provider, and deliberately
     * NOT through sendSmsByDidww / sendSmsByTelnyx - those (correctly) refuse a
     * recipient who is now opted out, and this is the reply that tells them the
     * opt-out worked. Not billed to a user and not written to a chat: it is a
     * carrier-rule reply, not a conversation. Never throws - a failed
     * confirmation must not break storing the inbound message.
     */
    static sendKeywordReply(provider: "DIDWW" | "TELNYX", ourNumber: string, customerNumber: string, body: string): Promise<void>;
    static getInboundSmsByDidww(requestData: any, userData: IUser): Promise<object>;
    static getInboundSmsByTelnyx: (requestData: any, userData: IUser) => Promise<object>;
    static getOmniInboundSms(requestData: any, userData: IUser): Promise<object>;
    static getUsernameById(key: string, pageSecret: string, platform: string, URL: any): Promise<any>;
    static createPrivateChatId(obj: any[]): string;
    static checkDayIndex: (day: string) => Promise<number>;
    static reportSummarySMS(requestData: any): Promise<object>;
    static updateSmsStatus(data: {
        provider_message_id: number;
        provider_status: string;
        status: string;
        delivered_at?: Date | null;
        raw_response: any;
    }): Promise<void>;
    static smsWebhookOLD(requestData: any, userData: IUser): Promise<object>;
    static smsWebhook(requestData: any, userData: IUser): Promise<object>;
    static checkGoodAndBadWord(requestData: any): Promise<any>;
}
