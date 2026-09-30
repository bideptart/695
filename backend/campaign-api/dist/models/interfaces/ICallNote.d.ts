export interface ICallNote {
    _id?: string;
    uuid: string;
    companyId: string;
    campaignNumberId: object;
    campaignDetail: object;
    contactId: string;
    sipcallId: string;
    source: "Contact" | "Lead";
    notes: [Object];
    createdAt: Date;
    updatedAt: Date;
}
