import { IRoutingSkills, ISkillCategoryRequest, ISkillCategoryRow, ISkillPeopleGetRequest, ISkillPeopleSetRequest, ISkillPerson, ISkillPaginatedList, ISkillRequest, ISkillUuId, IUserSkillRated, IUserSkillsGetRequest, IUserSkillsSetRequest, IUsersSkillsGetRequest } from "@/interfaces/ISkill";
import { IPaginationQuery } from "@/interfaces/IRequest";
import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
export declare class SkillRepository extends BaseTenantRepository {
    private static getAuditDisplayName;
    static emptyRoutingSkills(): IRoutingSkills;
    static upsert(requestData: ISkillRequest, userData: IUser): Promise<object>;
    static list(requestData: IPaginationQuery, userData: IUser): Promise<ISkillPaginatedList>;
    static delete(requestData: ISkillUuId, userData: IUser): Promise<object>;
    static getUserSkills(requestData: IUserSkillsGetRequest, userData: IUser): Promise<{
        user_uuid: string;
        skills: IUserSkillRated[];
    }>;
    static getUsersSkills(requestData: IUsersSkillsGetRequest, userData: IUser): Promise<{
        users: Record<string, IUserSkillRated[]>;
    }>;
    static setUserSkills(requestData: IUserSkillsSetRequest, userData: IUser): Promise<{
        user_uuid: string;
        skills: IUserSkillRated[];
    }>;
    static getSkillPeople(requestData: ISkillPeopleGetRequest, userData: IUser): Promise<{
        skill_id: string;
        name: string;
        description: string;
        people: ISkillPerson[];
    }>;
    static setSkillPeople(requestData: ISkillPeopleSetRequest, userData: IUser): Promise<{
        skill_id: string;
        people: ISkillPerson[];
    }>;
    static routingSkillsForUsers(userData: IUser, userUuids: string[]): Promise<Map<string, IRoutingSkills>>;
    private static ratedSkillsFor;
    static ensureCategories(tenantDB: any, companyId: string, userData: IUser): Promise<{
        general: any;
        byId: Map<string, any>;
        rows: any[];
    }>;
    static listCategories(userData: IUser): Promise<{
        rows: ISkillCategoryRow[];
    }>;
    static upsertCategory(requestData: ISkillCategoryRequest, userData: IUser): Promise<object>;
    static deleteCategory(requestData: ISkillUuId, userData: IUser): Promise<object>;
    private static userUuidsHolding;
    static propagateToQueues(userData: IUser, userUuids: string[]): Promise<void>;
}
