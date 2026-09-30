export default class CommonHelper {
    static gsm7Chars: string;
    static gsm7ExtChars: string;
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix?: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static ensurePlusPrefix(input: string): Promise<string>;
    static removePlusPrefix(input: string): Promise<string>;
    static isGsm7(text: string): Promise<boolean>;
    static addPlusIfNotExist(number: string): string;
    static calculateSegments(message: string): Promise<{
        encoding: import("sms-length").Encoding;
        segmentSize: number;
        segments: number;
    }>;
    static escapeRegex(str: string): string;
    static getToken(company_uuid: string): Promise<any>;
    static sendAiGeneratedResponse(sms: any): Promise<any>;
    static getOmniInboundSmsData(decodedData: any): Promise<any>;
    static getOmniToNumberData(number: string): Promise<object>;
    static getClientIp(req: any): Promise<string>;
    static generateCampaignCode(length?: number): Promise<string>;
    static getServerIp: () => string;
    static sendOtp(to: string, message: string): Promise<object | undefined>;
    static checkGoodAndBadWord(requestData: any): Promise<any>;
}
