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
    filter: any[];
    filter_date: FilterDate;
}

export interface IvrVoicesListRequest {
    language?: string;
    locale?: string;
}

export interface IvrVoiceSynthesisRequest {
    text: string;
    voice?: string;
    short_name?: string;
    locale?: string;
    output_format?: string;
}

export interface IvrVoiceBase64UploadRequest {
    audio_base64: string;
    name?: string;
    type?: string;
    mime_type?: string;
    size: number;
    duration: number;
    is_default?: boolean;
}

export interface IvrFilesDeleteRequest {
    uuid: string;
}
