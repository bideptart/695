import { IUser } from "@/RequestWithUser";
export default class CommonHelper {
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix?: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static ensurePlusPrefix(input: string): Promise<string>;
    static removePlusPrefix(input: string): Promise<string>;
    static formatToE164(phone: string): string;
    static escapeRegex(str: string): string;
    static getClientIp(req: any): Promise<string>;
    static chunkArray: <T>(array: T[], size: number) => T[][];
    static generateRandomExtension(company_uuid: any, campaignId?: any): Promise<string>;
    private static shuffle;
    static parseBooleanUploadOption: (value: any) => boolean;
    static normalizePhoneWithCountryCode: (phone?: any, countryPrefix?: any, strictCountryCode?: boolean) => {
        isValid: boolean;
        phone: string;
    };
    static toUtcConversion(dateValue: string | Date, timezoneName?: string): Promise<string>;
    static fetchDncNumbers: () => Promise<any>;
    static normalizePhone: (phone: string) => Promise<string>;
    static normalizePhoneForDuplicateCheck: (phone: string) => string;
    static deriveTenantDbNameFromDomain: (domain?: string | null) => string;
    static createUserObject: (userPayload: any) => IUser;
    static callActivityUserObject: (userPayload: any) => IUser;
    static createAgentDetail: (userPayload: any, userData?: Partial<IUser>) => {
        user_uuid: string;
        company_uuid: string;
        first_name: string;
        last_name: string;
        username: string;
        email: string;
        extension: string;
        role: string;
        domain: string;
    };
    static capitalizeFirstLetter(text: string): string;
}
