import { Types } from "mongoose";

export interface IGroupAuditUser {
    user_uuid: string | null;
    company_uuid: string | null;
    name: string | null;
    extension: string | null;
}

export interface IGroup {
    _id: string;
    name: string;
    company_uuid: string;
    createdById: string;
    createdByName: string;
    createdBy: IGroupAuditUser | null;
    updatedBy: IGroupAuditUser | null;
    leadCount: number;
    createdAt: Date;
    updatedAt: Date;
};
