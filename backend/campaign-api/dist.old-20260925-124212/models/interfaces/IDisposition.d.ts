export declare enum DispositionTypeEnum {
    SYSTEM = "SYSTEM",
    AGENT = "AGENT"
}
export interface IDispositionDetails {
    name: string;
    colorCode: string;
    description?: string;
}
export interface IDisposition {
    _id: string;
    company_uuid: string;
    client_uuid?: string;
    siteId: string;
    createdById: string;
    updatedById: string | null;
    dispositionType: DispositionTypeEnum | null;
    createdByName: string;
    updatedByName: string | null;
    disposition: IDispositionDetails | null;
    createdAt: Date;
    updatedAt: Date;
}
