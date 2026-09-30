import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "@/repositories/BaseTenantRepository";
export interface IAgentDayRequest {
    date_from?: string;
    date_to?: string;
    from_date?: string;
    to_date?: string;
    timezone?: string;
    user_uuids?: string[];
    queue_uuid?: string;
    campaign_id?: string;
    allowances?: Record<string, number>;
    flat?: boolean;
}
export declare const ROLLUP_GRACE_MS: number;
export declare class AgentDayRepository extends BaseTenantRepository {
    static maxRows: number;
    static maxIntervalPersonDays: number;
    private static inflight;
    static replyTtlMs: number;
    private static replies;
    private static remembered;
    private static replyKey;
    private static dateOf;
    private static todayIn;
    private static addDays;
    private static domainOfAgentName;
    private static rollupModel;
    private static figuresFor;
    private static dayHasSomething;
    private static load;
    private static loadOnce;
    private static loadInner;
    private static sortedPeople;
    private static range;
    private static reply;
    private static flatten;
    static summary(request: IAgentDayRequest, userData: IUser): Promise<object>;
    private static summaryNow;
    static intervals(request: IAgentDayRequest, userData: IUser): Promise<object>;
    private static intervalsNow;
    static breaks(request: IAgentDayRequest, userData: IUser): Promise<object>;
    private static breaksNow;
    static preview(request: IAgentDayRequest, userData: IUser): Promise<object>;
    private static previewNow;
}
