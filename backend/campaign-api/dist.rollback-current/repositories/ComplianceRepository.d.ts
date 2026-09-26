import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
/**
 * The figures a regulator asks for, straight from the campaign call log:
 * per campaign per day (abandon rate against the cap) and per outgoing
 * number per day (calls, answers, callbacks). Nothing is stored; every
 * request reads the log for the window asked for, so the numbers always
 * match the calls.
 */
export interface IComplianceReportRequest {
    from?: string;
    to?: string;
    timezone?: string;
    campaignId?: string;
    abandonCapPercent?: number;
}
export declare class ComplianceRepository extends BaseTenantRepository {
    static complianceReport(request: IComplianceReportRequest, userData: IUser): Promise<object>;
}
