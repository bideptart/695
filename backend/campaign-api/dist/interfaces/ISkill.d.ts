export interface ISkillRequest {
    name: string;
    description?: string | null;
    category_id?: string | null;
    code?: string | null;
    uuid?: string;
}
export type SkillCategoryKind = "language" | "general";
export interface ISkillCategoryRequest {
    name: string;
    kind?: SkillCategoryKind | null;
    description?: string | null;
    sort?: number | null;
    uuid?: string;
}
export interface ISkillCategoryRow {
    _id: string;
    company_uuid: string;
    name: string;
    kind: SkillCategoryKind;
    description: string;
    sort: number;
    is_default: boolean;
    skillCount: number;
}
export interface ISkillUuId {
    uuid: string;
}
export interface ISkillRow {
    _id: string;
    company_uuid: string;
    name: string;
    description: string;
    category_id: string;
    category_name: string;
    category_kind: SkillCategoryKind;
    category_sort: number;
    code: string;
    peopleCount: number;
    createdAt?: Date;
    updatedAt?: Date;
}
export interface ISkillPaginatedList {
    total: number;
    limit: number;
    page: number;
    rows: ISkillRow[];
    totalPages: number;
}
export interface IUserSkillsGetRequest {
    user_uuid: string;
}
export interface IUserSkillsSetRequest {
    user_uuid: string;
    skills: Array<{
        skill_id: string;
        stars: number;
    }>;
}
export interface IUserSkillRated {
    skill_id: string;
    name: string;
    description: string;
    category_id: string;
    category_name: string;
    category_kind: SkillCategoryKind;
    stars: number;
}
export interface IRoutingSkills {
    skills: string[];
    skill_stars: Record<string, number>;
    skill_names: Record<string, string>;
}
export interface ISkillPeopleGetRequest {
    skill_id: string;
}
export interface ISkillPerson {
    user_uuid: string;
    stars: number;
}
export interface ISkillPeopleSetRequest {
    skill_id: string;
    people: ISkillPerson[];
}
export interface IUsersSkillsGetRequest {
    user_uuids: string[];
}
