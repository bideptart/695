import { Types } from "mongoose";
import { IGroupAuditUser } from "@/models/interfaces/IGroup";

// Base list request
export interface IPaginationQuery {
    page?: number;
    limit?: number;
    search?: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
}

// Lead list request

export interface ILeadListRequest extends IPaginationQuery {
    groupId: string
}

export interface ILeadGroupGlobalSearchRequest {
    searchText?: string;
    limit?: number;
}
export interface ISaveLeadRequest {
    _id?: string;
    lead_uuid?: string;
    company_uuid: string;
    createdById: string;
    groupId: Record<string, any> | null | "";
    firstName: string;
    middleName: string;
    lastName: string;
    phone: string;
    email: string;
    importantDate: string;
    company: string;
    website: string;
    title: string;
    industry: string;
    twitter: string;
    facebook: string;
    linkedin: string;
    street: string;
    city: string;
    state: string;
    zipcode: string;
    description: string;
    country: Object;
    address?: object;
    socialMedia?: object;
    fetchContactWhichCrm?: string;
    pushContactWhichCrm?: object;
    createdAt: Date;
}
export interface ILeadList {
    _id?: Types.ObjectId;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    phone: string;
    email?: string | null;
    company?: string | null;
    title?: string | null;
    website?: string | null;
    industry?: string | null;
    address?: object | null;
    socialMedia?: object | null;
    fetchContactWhichCrm?: string | null;
    pushContactWhichCrm?: object | null;
    country?: object | null;
    createdById?: string | null;
    createdByName?: string | null;
    groupId?: Types.ObjectId[] | null;
    twitter?: string | null;
    facebook?: string | null;
    linkedin?: string | null;
    street?: string | null;
    city?: string | null;
    state?: string | null;
    zipcode?: string | null;
    description?: string | null;
    importantDate?: string | null;
}
export interface IUpdateLeadRequest {
    leadId: string;
    groupId: Types.ObjectId[];
    firstName: string;
    middleName: string;
    lastName: string;
    phone: string;
    email: string;
    importantDate: string;
    company: string;
    website: string;
    title: string;
    industry: string;
    twitter: string;
    facebook: string;
    linkedin: string;
    street: string;
    city: string;
    state: string;
    zipcode: string;
    description: string;
    country: Object;
};
export interface IPaginatedLeadList {
    total: number;
    limit: number;
    page: number;
    rows: ILeadList[];
    totalPages: number;
}

// Group Lead requests
export interface ILeadGroupSaveRequest {
    groupId: string;
    name: string;
};

export interface IDeleteLeadSingle {
    leadId: string;
}

export interface IGroupList {
    _id: string;
    name: string;
    company_uuid: string | null | "";
    createdById: string;
    createdByName: string;
    createdBy?: IGroupAuditUser | null;
    updatedBy?: IGroupAuditUser | string[] | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface ILeadGroupGlobalSearchRow {
    _id: string;
    name: string;
    leadCount: number;
}

export interface ILeadGroupGlobalSearchResult {
    rows: ILeadGroupGlobalSearchRow[];
}

export interface IPaginatedGroupList {
    total: number;
    limit: number;
    page: number;
    rows: IGroupList[];
    totalPages: number;
}
export interface IGroupById {
    groupId: string;
}
export interface IDeleteGroupSingle {
    groupId: string;
}
