import { ICallStatisticsRequestListRequest, IRetryCallLogRequestListRequest } from "@/interfaces/ICampaignRequest";
import { IUser } from "@/RequestWithUser";
import "moment-timezone";
import { BaseTenantRepository } from "./BaseTenantRepository";
export declare class CallStatisticsRepository extends BaseTenantRepository {
    static callStatisticsList(requestData: ICallStatisticsRequestListRequest, userData: IUser): Promise<object>;
    static callStatisticsCampaignList(requestData: ICallStatisticsRequestListRequest, userData: IUser): Promise<object>;
    static memberCallsReport(requestData: ICallStatisticsRequestListRequest, userData: IUser): Promise<object>;
    static retryCallLogList(requestData: IRetryCallLogRequestListRequest, userData: IUser): Promise<object>;
}
