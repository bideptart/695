export interface ICrmTokenAttributes {
    _id: string;
    uuid: string;
    userId: string;
    companyId: string;
    siteId: string;
    domain: string;
    accessToken: string;
    refreshToken: string;
    expiredAt: Date;
    tokenInfo: Record<string, any>;
    subscription: Record<string, any>;
    lastSyncedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    type: "HUBSPOT" | "SALESFORCE" | "PIPEDRIVE" | "ZENDESK" | "ZAPIER" | "ZOHO" | "MONDAY";
}
