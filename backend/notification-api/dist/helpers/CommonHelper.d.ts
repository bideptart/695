export default class CommonHelper {
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static toCamelCase(str: string): Promise<string>;
}
