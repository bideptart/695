import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
import { IGroupList, IPaginatedGroupList, IPaginatedLeadList, IPaginationQuery, ILeadListRequest, IGroupById, ILeadGroupSaveRequest, IDeleteGroupSingle, IUpdateLeadRequest, IDeleteLeadSingle, ILeadGroupGlobalSearchRequest, ILeadGroupGlobalSearchResult } from "@/interfaces/ILeadRequest";
export declare class LeadRepository extends BaseTenantRepository {
    private static readonly UPLOAD_NAME_MAX_LENGTH;
    private static readonly EMAIL_REGEX;
    private static escapeRegex;
    private static sanitizeUploadName;
    private static sanitizeUploadEmail;
    private static normalizeUploadedLeadRow;
    private static normalizeGroupObjectIds;
    private static buildGroupMetaFilter;
    private static extractGroupIds;
    private static buildGroupAuditUser;
    private static syncGroupLeadCounts;
    static leadList(requestData: ILeadListRequest, userData: IUser): Promise<IPaginatedLeadList>;
    static updateLead(requestData: IUpdateLeadRequest, userData: IUser): Promise<Boolean>;
    static deleteLead(requestData: IDeleteLeadSingle, userData: IUser): Promise<object>;
    static addLeadCsvXlsx(requestData: any, userData: any): Promise<{
        message: string;
        result?: undefined;
    } | {
        message: string;
        result: {
            success: number;
            fail: number;
            duplicate: number;
        };
    }>;
    static processLeadFile({ filePath, userData, groupId, countryPrefix, strictCountryCode }: any): Promise<{
        success: number;
        fail: number;
        duplicate: number;
    }>;
    static leadGroupUpsert(requestData: ILeadGroupSaveRequest, userData: IUser): Promise<Boolean>;
    static leadGroupList(requestData: IPaginationQuery, userData: IUser): Promise<IPaginatedGroupList>;
    static leadGroupGlobalSearch(requestData: ILeadGroupGlobalSearchRequest, userData: IUser): Promise<ILeadGroupGlobalSearchResult>;
    static leadGroupById(requestData: IGroupById, userData: IUser): Promise<IGroupList>;
    static deleteGroup(requestData: IDeleteGroupSingle, userData: IUser): Promise<boolean>;
}
