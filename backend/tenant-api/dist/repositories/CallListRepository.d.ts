import { CallHistoryByIdRequest, CallListRequest, CallListResponse, ISendVoicemailRequest, RequestCallHistory, ISendEmailWebhookRequest, InboundCallRequest, ICallVolumeRequest, IReportAgentRequest, ICallQueueListRequest, ICallQueueRequest, CallAnalyticsRequest, localCallListRequest } from "../interfaces/CallListRequest";
import { User } from "../globalRequest";
import { ContactActivityRequest } from "../interfaces/requests/ICallHandlingInterface";
export declare class CallListRepository {
    static callHistory: (tenantDbName: string, request: RequestCallHistory, authUser: User) => Promise<any>;
    static getLocalCallList(tenantDbName: string, request: localCallListRequest, authUser: User): Promise<CallListResponse | any>;
    static getCallListNew(tenantDbName: string, request: CallListRequest, authUser: User): Promise<CallListResponse | any>;
    private static lookupExtensionName;
    private static formatPhoneCallRow;
    static getPhoneCallList(tenantDbName: string, request: CallListRequest, authUser: User): Promise<CallListResponse | any>;
    static callAnalytics(tenantDbName: string, request: CallAnalyticsRequest): Promise<{
        chartData: {
            name: any;
            Incoming: number;
            Outgoing: number;
            Missed: number;
        }[];
        summary: {
            serviceLevel: number;
            incomingACD: string;
            outgoingACD: string;
            avgProcessingTime: string;
            totalDuration: string;
            totalCalls: number;
        };
    }>;
    static inboundCalls: (tenantDbName: string, request: InboundCallRequest, authUser: User) => Promise<any>;
    static callVolume: (tenantDbName: string, request: ICallVolumeRequest, authUser: User) => Promise<any>;
    static reportAgents: (tenantDbName: string, request: IReportAgentRequest, userData: User) => Promise<any>;
    static callQueueList: (tenantDbName: string, request: ICallQueueListRequest, userData: User) => Promise<any>;
    static queueSeries: (tenantDbName: string, request: any, userData: User) => Promise<any>;
    static callQueue: (tenantDbName: string, request: ICallQueueRequest, authUser: User) => Promise<any>;
    static getCallListStats: (tenantDbName: string, request: CallListRequest, authUser: User) => Promise<CallListResponse | any>;
    static callGraph: (tenantDbName: string, request: CallListRequest, authUser: User) => Promise<CallListResponse | any>;
    static callHistoryById: (tenantDbName: string, authUser: User, uuid: string, request: CallHistoryByIdRequest) => Promise<any>;
    static liveCallTodaySummary: (tenantDbName: string, request: {
        timezone?: string;
    }) => Promise<any>;
    static callHistorylist: (tenantDbName: string, req: any) => Promise<any>;
    static callHistoryGraph: (tenantDbName: string, req: any) => Promise<any>;
    static callHistoryDeleteById: (tenantDbName: string, authUser: User, uuid: string) => Promise<any>;
    static sendVoicemail: (request: ISendVoicemailRequest) => Promise<any | null>;
    static sendEmailWebhook: (request: ISendEmailWebhookRequest) => Promise<any | null>;
    static callContactActivity: (tenantDbName: string, request: ContactActivityRequest) => Promise<any | null>;
    static xmlBasedCallLogs: (tenantDbName: string, request: any) => Promise<any>;
    static updateContactDataInCallHistory: (tenantDbName: string, request: any) => Promise<any>;
    static cdrRoleBaseFilter(whereCallHistoryQuery: any, userData: User): Promise<any>;
    private static formatCallVolumeDuration;
    static cdrRoleBaseFilterRaw(userData: User): Promise<any>;
    static checkDayIndex: (day: string) => Promise<number>;
}
