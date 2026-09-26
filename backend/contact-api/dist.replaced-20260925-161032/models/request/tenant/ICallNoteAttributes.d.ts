export interface ICallNoteAttributes {
    _id?: string;
    uuid: string;
    companyId: string;
    siteId: string;
    campaignNumberId: object;
    campaignDetail: object;
    contactId: string;
    sipcallId: string;
    source: "Contact" | "Lead";
    notes: [Object];
    createdAt: Date;
    updatedAt: Date;
}
