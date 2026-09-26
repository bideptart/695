export declare class LiveCallRepository {
    static liveCallList(requestData: any): Promise<{
        liveCalls: (import("mongoose").FlattenMaps<any> & Required<{
            _id: unknown;
        }> & {
            __v: number;
        })[];
        summary: any;
    }>;
    private static getTodayCallbackData;
    static liveCallTodaySummary(requestData: any): Promise<any>;
    static liveCallTodaySummaryLegacy(requestData: any): Promise<any>;
    static activeCampaignList(requestData: any): Promise<{
        name: any;
        uuid: any;
        campaignId: string;
        dialed: number;
        connected: number;
        failed: number;
        connectedPercent: number;
        live: any;
    }[]>;
    static campaignCallFlowFunnel(requestData: any): Promise<any>;
    static campaignAgentData(requestData: any): Promise<{
        agents: {
            agent_extension: any;
            agent_name: any;
            total_calls: any;
            avg_handle_time: any;
            utilization_percent: number;
        }[];
        top_calls: {
            agent_extension: any;
            agent_name: any;
            total_calls: any;
            avg_handle_time: any;
            utilization_percent: number;
        };
        bottom_calls: {
            agent_extension: any;
            agent_name: any;
            total_calls: any;
            avg_handle_time: any;
            utilization_percent: number;
        };
    }>;
    static campaignAiLiveCall(requestData: any): Promise<any>;
    private static getMainApiResult;
    private static getAiChatCounts;
    private static buildSentimentComponentExpr;
    private static buildHasSentimentDataExpr;
    private static sanitizeSentimentComponent;
    private static normalizeSentimentScores;
    private static calculateAvgSentiment;
    private static calculateSentimentCountPercents;
    private static calculateCombinedSentiment;
    static campaignAiAgentData(requestData: any): Promise<{
        agents: any[];
        summary: {
            agent_sentiment_top: {
                agent_name: any;
                agent_extension: any;
                avg_sentiment: any;
            };
            agent_sentiment_bottom: {
                agent_name: any;
                agent_extension: any;
                avg_sentiment: any;
            };
            idle_over_5_minutes: {
                agent_name: any;
                agent_extension: any;
            }[];
        };
    }>;
}
