export default class CommonHelper {
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static getClientIpFromSocket(socket: any): Promise<string>;
    static capitalize(str: string): Promise<string>;
}
