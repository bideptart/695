import { IUser } from "@/RequestWithUser";
export declare class SalesforceRepository {
    private static readonly TYPE;
    private static readonly DEFAULT_LOGIN_URL;
    private static readonly DEFAULT_API_VERSION;
    private static readonly DEFAULT_TOKEN_EXPIRY_SECONDS;
    private static getSalesforceCredentials;
    static AuthLegacy(requestData: any): Promise<string>;
    static Auth(requestData?: any): Promise<string>;
    static getTokenLgacy(requestData: any, userData: IUser): Promise<any>;
    static getSalesforceToken(requestData: any, userData: IUser): Promise<any>;
    static callback(requestData: any, userData?: IUser): Promise<any>;
    static createContact(requestData: any, userData?: IUser): Promise<any>;
    static updateContact(requestData: any, userData?: IUser): Promise<any>;
    static getContact(requestData: any, userData?: IUser): Promise<any>;
    static listContacts(requestData: any, userData?: IUser): Promise<any>;
    static removeContact(requestData: any, userData?: IUser): Promise<any>;
    static searchContact(requestData: any, userData?: IUser): Promise<any>;
    static accountDetail(requestData: any, userData: IUser): Promise<any>;
    static isConnected(userData: IUser): Promise<any>;
    static disconnect(userData: IUser): Promise<string>;
    static getUserSalesforceToken(userId: string, requestData?: any): Promise<string | null>;
    static createCallLog(requestData: any, userData: IUser): Promise<any>;
    static webhook(requestData: any): Promise<any>;
    /**
     * Backend-driven replacement for the Apex-trigger webhook: polls every connected
     * Salesforce org for Contacts modified since that org's last successful sync and
     * feeds each one into the same webhook() handler used for inbound callouts.
     */
    static pollAllOrgs(): Promise<void>;
    private static pollOrgContacts;
    private static runWithActiveConnection;
    private static runWithResolvedConnection;
    private static getActiveConnection;
    private static getUserSalesforceRecord;
    private static exchangeCodeForToken;
    private static refreshAccessToken;
    private static saveTokenRecord;
    private static resolveContactPayload;
    private static resolveContactId;
    private static normalizeContactListResponse;
    private static fetchIdentity;
    private static logSalesforceOrganizationDetails;
    private static fetchConnectedAppOwnerDetails;
    private static parseSalesforceIdentityPath;
    private static getApiVersion;
    private static getMainApiWebhookUrl;
    private static resolveDirectConnection;
    private static validateCodeVerifier;
    private static getCodeChallenge;
    private static salesforceHeaders;
    private static cleanUndefined;
    private static escapeSOQL;
    private static isInvalidSessionError;
    private static throwAxiosError;
}
