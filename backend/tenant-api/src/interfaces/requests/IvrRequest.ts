export interface FilterDate {
    from?: Date;
    to?: Date;
}

export interface IvrRequest {
    uuid?: string;
    name: string;
    greetings: string;
    settings: string;
    greeting_short: string;
    invalid_sound: string;
    no_input_sound: string;
    max_failures: number;
    max_timeouts: number;
    timeout_limit: number;
    exec_on_max_failures: string;
    exec_on_max_timeouts: string;
    ivr_option: JSON | null;
    generic_keys: string;
    language: string;
    site: string;
    did_number?: string;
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
