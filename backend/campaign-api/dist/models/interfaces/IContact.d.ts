import { Mixed, Types } from "mongoose";
export interface IContactNewName {
    first: string | null;
    last: string | null;
    middle: string | null;
}
export interface IContactNewContact {
    email: string | null;
    phone: string | null;
}
export interface IContactNewProfile {
    gender: string | null;
    dob: Date | null;
    title: string | null;
    company: string | null;
    webpage: string | null;
    contactPic: string | null;
}
export interface IContactNewAddress {
    street: string | null;
    city: string | null;
    state: string | null;
    zipcode: string | null;
    country: object | null;
}
export interface IContactNewSocial {
    twitter: string | null;
    facebook: string | null;
    linkedin: string | null;
}
export interface IContactNewSystem {
    domain: string | null;
    extension: string | null;
}
export interface IContactNewMeta {
    createdBy: string | null;
    updatedBy: string[];
    createdByName: string;
}
export interface IGroupNewMeta {
    id: Types.ObjectId;
    source: "CONTACT" | "LEAD";
}
export interface ICRMMeta {
    crmId: string;
    fetchContactWhichCrm: string;
    pushContactWhichCrm: Mixed;
    hubSpotCrmDetails: Mixed;
}
export interface IContactNew {
    _id?: string;
    companyId: Types.ObjectId | string | null;
    siteId: string | null;
    name: IContactNewName;
    contact: IContactNewContact;
    profile: IContactNewProfile;
    address: IContactNewAddress;
    social: IContactNewSocial;
    system: IContactNewSystem;
    meta: IContactNewMeta;
    groupMeta: [Types.ObjectId | null];
    deletedAt: Date | null;
    is_vip: boolean;
    is_blocked: boolean;
    is_dnc: boolean;
    consent?: {
        status: string;
        date?: Date | null;
        source?: string | null;
    };
    dialPreference?: "ANY" | "PREVIEW";
    tag: "STANDARD" | "VIP" | "BLOCK" | "DNC";
    crm: ICRMMeta;
    mode: string;
    modeUuid: string;
    type: string;
    agencyId: string;
    createdAt: Date;
    updatedAt: Date;
}
export interface IGroupNewMeta {
    id: Types.ObjectId;
    source: "CONTACT" | "LEAD";
}
