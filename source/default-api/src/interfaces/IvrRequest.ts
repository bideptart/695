export interface FilterDate {
    from?: Date;
    to?: Date;
}

export interface IvrRequest {
    uuid?: string;
    name: string;
    greeting: string;
    greeting_short: string;
    invalid_sound: string;
    no_input_sound: string;
    max_failures: number;
    max_timeouts: number;
    timeout_limit: number;
    exec_on_max_failures: object;
    exec_on_max_timeouts: object;
    ivr_option: Array<object>;
    generic_keys: object;
    language: string;
    site: string;
    extension: string;
}

export interface IvrListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}

export interface IvrDeleteRequest {
    uuid: string;
}
export interface IvrInfoRequest {
    uuid: string;
}
