export interface IRequestBody {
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
    search: string;
    filter_date: FilterDate;
}