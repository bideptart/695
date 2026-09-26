import { IDispositionRequest, IDispositionUuId, IPaginatedList } from "@/interfaces/IDisposition";
import { IPaginationQuery } from "@/interfaces/IRequest";
import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
export declare class DispositionRepository extends BaseTenantRepository {
    private static getAuditDisplayName;
    static upsert(requestData: IDispositionRequest, userData: IUser): Promise<object | void>;
    static list(requestData: IPaginationQuery, userData: IUser): Promise<IPaginatedList>;
    static delete(requestData: IDispositionUuId, userData: IUser): Promise<object>;
}
