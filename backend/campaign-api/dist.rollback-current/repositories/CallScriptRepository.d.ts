import { ICallScriptById, ICallScriptList, ICallScriptRequest, ICallScriptUuId, IPaginatedList } from "@/interfaces/ICallScript";
import { IPaginationQuery } from "@/interfaces/IRequest";
import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
export declare class CallScriptRepository extends BaseTenantRepository {
    private static getAuditDisplayName;
    static upsert(requestData: ICallScriptRequest, userData: IUser): Promise<object | void>;
    static list(requestData: IPaginationQuery, userData: IUser): Promise<IPaginatedList>;
    static delete(requestData: ICallScriptUuId, userData: IUser): Promise<object>;
    static callScriptById(requestData: ICallScriptById, userData: IUser): Promise<ICallScriptList>;
}
