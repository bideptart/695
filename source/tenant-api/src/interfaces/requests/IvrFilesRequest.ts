export interface IvrFilesRequest {
    user_uuid: string;
    name: string;
    filename: string;
    duration: number;
    size: number;
    type: string;
    is_default: boolean;
}
export interface UpdateIvrFilesRequest {
    greeting_uuid: string;
    name: string;
}

export interface FilterDate {
    from?: Date;
    to?: Date;
}

export interface IvrFilesListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    type?: string;
    search?: string;
    filter: any[];
    filter_date: FilterDate;
}

export interface IvrFilesDeleteRequest {
    uuid: string;
}

/* Who is asking. Carried from default-api in the X-User-* headers. */
export interface IvrFilesCaller {
    user_uuid: string;
    role: string;
}

export interface IvrFilesByFilenameRequest {
    filename: string;
}
