import { Document, Types } from 'mongoose';

export interface IContactLeadAttributes {
    _id?: Types.ObjectId;
    uuid?: string;
    companyId: string;
    createdById: string;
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
};

