export interface FilterDate {
    from?: Date;
    to?: Date;
}

export interface IContact {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}

export interface IContactBody {
    uuid?: string;
    name: string;
    user_uuid?: string;
    email?: string;
    phone: string;
    address?: string;
    country?: string;
    state?: string;
    city?: string;
    zip?: string;
    profile?: string;
    favourite?: number;
}