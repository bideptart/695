import moment from "moment-timezone";
export default class CommonHelper {
    static readonly algorithm = "aes-256-cbc";
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static validateEmail(value: string): boolean;
    static generateUniqueTimeString(): Promise<string>;
    static ensurePlusPrefix(input: string): Promise<string>;
    static removePlusPrefix(input: string): Promise<string>;
    static getKeyAndIV(secret: string): Promise<{
        key: NonSharedBuffer;
        iv: Buffer<ArrayBuffer>;
    }>;
    static encrypt(text: any): Promise<string>;
    static decrypt(encryptedText: any): Promise<string>;
    static timeZoneConversion(dateValue: any, timezoneName?: string): Promise<moment.Moment>;
    static toUtcConversion(dateValue: any, timezoneName?: string): Promise<string>;
    static timeZoneView(dateValue: any, timezoneName?: string): Promise<string>;
    static replacePlaceholdersMessage(message: string, contactInfo: any): Promise<string>;
    static generateUniqueCode(length?: number): Promise<string>;
    static readonly chunkArray: <T>(array: T[], size: number) => Promise<T[][]>;
    static getClientIp(req: any): Promise<string>;
    static capitalize(str: string): Promise<string>;
    static getDateWithTime(time: string, tz: string): Promise<Date | string>;
    static getSession(userID: string): Promise<any>;
    static notifyViaPush(userID: string, meetingId: string, pushType: "voip" | "normal", callType: string, data: Record<string, any>): Promise<any>;
    static notifyViaEvent(event: string, payload: any, userId: string): Promise<void>;
    static notifyActivityCount(userID: any): Promise<void>;
    static generateChatId(obj: any): Promise<any>;
    static getMentionUserId(obj: any): Promise<any>;
    static getMessageText(obj: any): Promise<string>;
    static filterBadWords(chatPayload: any): Promise<any>;
}
