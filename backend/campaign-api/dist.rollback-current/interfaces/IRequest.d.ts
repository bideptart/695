export interface IContactRequest {
    firstName: string;
    lastName: string;
    phone: string;
    email?: string | null | "";
    gender?: 'M' | 'F' | 'O' | null | "";
    dob?: Date | string | null | "";
    company?: string | null | "";
    address?: Record<string, any> | null | "";
    webpage?: string | null | "";
    contact_pic?: string | null | "";
    title?: string | null | "";
    socialMedia?: Record<string, any> | null | "";
    pushContactWhichCrm?: Record<string, any> | null | "";
    fetchContactWhichCrm?: Record<string, any> | null | "";
    mode?: string | null | "";
    mode_uuid?: string | null | "";
    api_key?: string | null | "";
    contact_uuid?: string;
    contactPic?: string;
    modeUuid?: string;
    domain: string;
}
export interface IContactList {
    firstName: string;
    lastName: string;
    phone: string;
    email?: string | null | "";
    gender?: 'M' | 'F' | 'O' | null | "";
    dob?: Date | string | null | "";
    company?: string | null | "";
    address?: Record<string, any> | null | "";
    webpage?: string | null | "";
    contact_pic?: string | null | "";
    title?: string | null | "";
    socialMedia?: Record<string, any> | null | "";
    pushContactWhichCrm?: Record<string, any> | null | "";
    fetchContactWhichCrm?: Record<string, any> | null | "";
    mode?: string | null | "";
    mode_uuid?: string | null | "";
    api_key?: string | null | "";
    contact_uuid?: string;
    contactPic?: string;
    modeUuid?: string;
    domain: string;
    created_at?: Date;
}
export interface IContactUuId {
    contact_uuid: string;
}
export interface IPaginationQuery {
    page?: number;
    limit?: number;
    search?: string;
    client_uuid?: string;
    dialMethod?: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
}
export interface IPaginatedContactList {
    total: number;
    limit: number;
    page: number;
    rows: IContactList[];
    totalPages: number;
}
