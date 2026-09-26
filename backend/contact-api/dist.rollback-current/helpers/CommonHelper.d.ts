export default class CommonHelper {
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static ensurePlusPrefix(input: string): string;
    static removePlusPrefix(input: string): string;
    static normalizePhoneForDuplicateCheck(input: string): string;
    static escapeRegexString(value: string): Promise<string>;
    static escapeRegex(str: string): string;
}
