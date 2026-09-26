export default class CommonHelper {
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static addPlusIfNotExist(number: string): Promise<string>;
    static parseTimeToSeconds(timeStr: any): Promise<any>;
}
