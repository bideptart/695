export declare enum DispositionTypeEnum {
    SYSTEM = "SYSTEM",
    AGENT = "AGENT"
}
export interface IDispositionDetails {
    name: string;
    description?: string;
}
export interface IDispositionRequest {
    dispositionType: DispositionTypeEnum;
    disposition: IDispositionDetails;
    uuid?: string;
    client_uuid?: string;
}
export interface IDispositionList {
    _id?: string;
    company_uuid: string;
    dispositionType: string;
    disposition: IDispositionDetails;
    createdAt?: Date;
    updatedAt?: Date;
    createdById?: string | null;
    createdByName?: string | null;
    updatedById?: string | null;
    updatedByName?: string | null;
}
export interface IDispositionUuId {
    uuid: string;
}
export interface IPaginationQuery {
    page?: number;
    limit?: number;
    search?: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
}
export interface IPaginatedList {
    total: number;
    limit: number;
    page: number;
    rows: IDispositionList[];
    totalPages: number;
}
