import { Types } from "mongoose";

export type ContactGroupGeneratedBy = "SYSTEM" | "COMPANY";
export type ContactGroupMode = "STATIC" | "SMART";

export interface IContactGroup {
    _id?: string;
    groupName: string;
    slug: string;
    description: string | null;
    type: string | null;
    companyId: string;
    siteId: string | null;
    createdBy: string | null;
    updatedBy: string[];
    generatedBy: ContactGroupGeneratedBy;
    groupMode: ContactGroupMode;
    isDefault: boolean;
    isActive: boolean;
    sortOrder: number;
    contactIds: Array<Types.ObjectId | string>;
    leadIds: Array<Types.ObjectId | string>;
    contactCount: number;
    client_uuid: string;
    filterCriteria: Record<string, any> | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface IContactGroupSeedContext {
    companyId: string;
}
