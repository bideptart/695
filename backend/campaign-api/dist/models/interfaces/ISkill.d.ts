import { Types } from "mongoose";
export interface ISkill {
    _id: string;
    company_uuid: string;
    name: string;
    description: string;
    category_id: Types.ObjectId | string | null;
    code: string;
    createdById: string | null;
    createdByName: string | null;
    updatedById: string | null;
    updatedByName: string | null;
    createdAt: Date;
    updatedAt: Date;
}
export interface ISkillCategory {
    _id: string;
    company_uuid: string;
    name: string;
    kind: "language" | "general";
    description: string;
    sort: number;
    is_default: boolean;
    createdById: string | null;
    createdByName: string | null;
    updatedById: string | null;
    updatedByName: string | null;
    createdAt: Date;
    updatedAt: Date;
}
export interface IUserSkillEntry {
    skill_id: Types.ObjectId | string;
    stars: number;
}
export interface IUserSkill {
    _id: string;
    company_uuid: string;
    user_uuid: string;
    skills: IUserSkillEntry[];
    updatedById: string | null;
    updatedByName: string | null;
    createdAt: Date;
    updatedAt: Date;
}
