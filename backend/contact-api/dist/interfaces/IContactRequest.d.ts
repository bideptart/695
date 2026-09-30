import { FilterDate } from "./Common";
export interface IContactListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}
export interface IAddContactRequest {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    gender: string;
    dob: string;
    company: string;
    address: string;
    notes: string;
    webpage: string;
    contact_pic: string;
    domain: string;
    extension: string;
    mode: string;
    mode_uuid: string;
    title: string;
    socialMedia?: object;
    fetchContactWhichCrm?: string;
    pushContactWhichCrm?: object;
}
export interface IAddAIContactRequest {
    ai_user_id: string;
    call_uuid: string;
    company_uuid: string;
    db_name: string;
    first_name: string;
    last_name: string;
    email?: string;
    phone: string;
    gender?: string;
    dob?: string;
    company?: string;
    address?: string;
    notes?: string;
    webpage?: string;
    contact_pic?: string;
    domain: string;
    extension?: string;
    mode?: string;
    mode_uuid?: string;
    title?: string;
    socialMedia?: object;
    fetchContactWhichCrm?: string;
    pushContactWhichCrm?: object;
}
export interface IDeleteContactRequest {
    contact_uuid: string;
}
export interface IPhoneInfoRequest {
    ext: string;
}
export interface IContactActivityNoteSaveRequest {
    contact_uuid: string;
    ContactUUID: string;
    sipcallID: string;
    campaign_detail: any;
    system_disposition?: object;
    call_status?: object;
    call_id: string;
    sipcall_id: string;
    creator_uuid: string;
    note: string;
    phone: string;
    disposition: string;
    callback_scheduled_date: string;
}
export interface IContactActivityListRequest {
    contact_id: string;
    phone: string;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}
export interface ICallNotesRequest {
    sipcall_id: string;
    phone: string;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}
export interface ICallNotesRequest {
    sipCallId: string;
    contactId: string;
    phone: string;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}
export interface IContactGroupAddRequest {
    groupName: string;
    type: string;
    description?: string | null;
    siteId?: string | null;
    groupMode?: "STATIC" | "SMART";
    isActive?: boolean;
    sortOrder?: number;
    contactIds?: string[];
    leadIds?: string[];
    idsToBeRemoved?: string[];
    filterCriteria?: Record<string, any> | null;
    groupId: string;
    client_uuid?: string;
}
export interface IContactGroupExportRequest {
    groupId: string;
    format?: "csv" | "xlsx";
    type?: "CONTACT" | "LEAD";
}
export interface IContactGroupContactLeadListRequest {
    groupId: string;
    page?: number;
    limit?: number;
}
export interface IContactRequest {
    contact_uuid?: string;
    contacts?: any[];
    companyId?: string;
    name: {
        first: string;
        last: string;
    };
    contact: {
        phone: string;
        email?: string | null;
    };
    profile?: {
        gender?: 'M' | 'F' | 'O' | null;
        dob?: Date | string | null;
        title?: string | null;
        company?: string | null;
        webpage?: string | null;
        contactPic?: string | null;
    };
    address?: {
        street?: string | null;
        city?: string | null;
        state?: string | null;
        zipcode?: string | null;
        country?: string | null;
    };
    social?: {
        twitter?: string | null;
        facebook?: string | null;
        linkedin?: string | null;
    };
    system?: {
        domain?: string | null;
        extension?: string | null;
    };
    groupMeta?: {
        id?: string;
        source?: "LEAD" | "CONTACT";
    } | {
        id?: string;
        source?: "LEAD" | "CONTACT";
    }[];
    is_vip?: boolean;
    is_blocked?: boolean;
    is_dnc?: boolean;
    client_uuid?: string;
    crm?: {
        crmId?: string | null;
        fetchContactWhichCrm?: string | null;
        pushContactWhichCrm?: any;
        hubSpotCrmDetails?: any;
    };
    crm_details?: Record<string, any>;
    mode?: string | null;
    modeUuid?: string | null;
    agencyId?: string | null;
    belongsTo?: string | null;
    type?: "LEAD" | "CONTACT";
}
export interface IPaginationQuery {
    page?: number;
    limit?: number;
    search?: string;
    client_uuid: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
    isLeadList: boolean;
    groupId: string;
}
export interface IPaginatedContactList {
    total: number;
    limit: number;
    page: number;
    rows: any[];
    totalPages: number;
}
export interface IContactUuId {
    contact_uuid: string;
    crm_details?: Record<string, any>;
}
export interface IHook {
    connectionTenant: string;
}
export interface ContactSearchRequest {
    phone: string;
    company_uuid: string;
    type?: "LEAD" | "CONTACT";
}
export interface IContactWebhookRequest {
    contact: {
        id: string;
        properties: Record<string, any>;
        phones: Record<string, any>;
        emails: Record<string, any>;
        first_name: string;
        last_name: string;
    };
    meta: any;
    hubspotAccount?: any;
    subscriptionType: string;
    belongsTo: "HUBSPOT" | "ZOHO" | "PIPEDRIVE" | "SALESFORCE" | "MONDAY";
    crm_details?: Record<string, any>;
}
export interface IContactSyncRequest {
    name: string;
    phone: string;
    email?: string | null;
    external_id?: string;
}
export interface IContactTagUpdateRequest {
    contact_uuid: string;
    tag: "STANDARD" | "VIP" | "BLOCK" | "DNC";
}
export interface IContactGroupDeleteRequest {
    groupId: string;
    type?: "LEAD" | "CONTACT";
}
export interface IContactFindOrCreateRequest {
    name?: string | null;
    email?: string | null;
    external_id?: string | null;
    external_id_type?: string | null;
}
