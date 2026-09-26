export interface IUserTemplateDate {
    from?: Date;
    to?: Date;
}

export interface IUserTemplate {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: IUserTemplateDate;
}

export interface IUserTemplateBody {
    uuid?: string;
    created_by: string;
    name: string;
    settings: string;
    greetings: string;
    call_forwarding: string;
}