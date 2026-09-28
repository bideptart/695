import { Mixed, Types } from "mongoose";

export interface ILead {
    _id?: Types.ObjectId;
    company_uuid: string;
    createdById: string;
    createdByName: string;
    groupId: Types.ObjectId[];
    firstName: string;
    middleName: string;
    lastName: string;
    phone: string;
    contactNumberType: string;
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
    country: Object | null;
    address?: object;
    socialMedia?: object;
    fetchContactWhichCrm?: string;
    pushContactWhichCrm?: object;
    crmLeadInfo: Mixed
};