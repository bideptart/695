export interface FilterDate {
    from?: Date;
    to?: Date;
}
export interface ICallHandlingDate {
    from?: Date;
    to?: Date;
}

export interface ICallHandling {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: ICallHandlingDate;
}

export interface ICallHandlingBody {
    uuid?: string;
    created_by: string;
    name: string;
    forward_call_actions: string;
}

export interface ContactActivityRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter_date: FilterDate;
    number: string;
}