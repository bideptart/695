import { Types } from "mongoose";
export type SourceType = 'LEAD' | 'CONTACT' | 'CALL' | 'QUEUE';
export interface INoteEntry {
    note: string;
    name: string;
    extension: string;
    user_uuid: string;
    source: SourceType;
    createdAt: Date | string;
}
export interface IAgentDisposition {
    _id: string;
    disposition: string;
    fullName: string;
    extension: string;
    user_uuid: string;
    createdAt: Date;
}
export interface ICallNotesWithDisposition {
    _id?: string;
    company_uuid: string;
    siteId: string;
    contactId: Types.ObjectId;
    sipCallId: string;
    campaignNumberId: Types.ObjectId;
    queueUuid: Types.ObjectId;
    callbackScheduledDate: Date;
    serviceDetail: Record<string, any>;
    source: 'CALL' | 'LEAD' | 'CONTACT' | 'QUEUE';
    contactName: string;
    contactPhone: string;
    contactEmail: string;
    disposition: Record<string, any>;
    notes: INoteEntry[];
    client_uuid: string;
    wrap_up_start_time: Date;
    wrap_up_end_time: Date;
    createdAt: Date;
    updatedAt: Date;
}
