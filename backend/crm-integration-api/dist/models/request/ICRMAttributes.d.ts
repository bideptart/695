export interface ICRMAttributes {
    _id: string;
    meetingId: string;
    companyId: string;
    siteId: string;
    createdById: string;
    type: "HUBSPOT" | "SALESFORCE" | "PIPEDRIVE" | "ZENDESK" | "ZAPIER" | "ZOHO" | "MONDAY";
    settings: object;
    createdAt: Date;
    updatedAt: Date;
}
