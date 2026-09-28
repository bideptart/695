export interface IRequestBody {
    company_uuid?: string;
    type?: string;
    search?: string;
    page?: number;
    limit?: number;
    filter?: Array<{ key: string; value: string }>;
}

interface FilterDate {
    from?: Date;
    to?: Date;
}


export interface IRequestTenant {
    type: string;
    site_uuid: string;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}