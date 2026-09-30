export interface INoteEntry {
    note: string;
    name: string;
    extension: string;
    user_uuid: string;
    source: string;
    createdAt?: Date;
}
export interface IAgentDisposition {
    _id: string;
    disposition: string;
    name: string;
    extension: string;
    uuid: string;
    createdAt: Date;
}
export interface IServiceDetail {
    name: string;
    uuid: string;
    type: string;
}
export type NoteSource = 'CALL' | 'LEAD' | 'CONTACT' | 'QUEUE';
export interface INoteDispositionSaveRequest {
    contactId?: string;
    campaignNumberId?: string;
    /** ME books the callback to this agent (the lead's owner); ANYONE clears the owner. */
    callbackOwner?: "ME" | "ANYONE" | string | null;
    queueUuid?: string;
    contactName?: string;
    contactEmail?: string;
    contactPhone: string;
    sipCallId: string;
    note: INoteEntry;
    source: NoteSource;
    serviceDetail: IServiceDetail;
    disposition: IAgentDisposition;
    callbackScheduledDate: Date;
    wrap_time_sec: number;
    client_uuid?: string;
    wrap_up_start?: Date;
    wrap_up_end?: Date;
}
export interface INoteListRequest {
    page?: number;
    limit?: number;
    sort?: {
        key: string;
        desc: boolean;
    };
    phone?: string;
    search?: string;
    filters?: Array<{
        key: string;
        value: any;
    }>;
    filter_date?: {
        from?: string;
        to?: string;
    };
}
