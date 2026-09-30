export default class CRMHelper {
    static getTokenInfo(accessToken: string): Promise<object | null>;
    static findTokenInDB(userId: string, type: string): Promise<any>;
    static getUserHubspotToken(userId: string, type: string): Promise<string | null>;
}
