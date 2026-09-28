export interface IMemberCallAnalytics {
    company_uuid: string;
    user_uuid: string;
    extension: string;
    type: "PREDICTIVE" | "PROGRESSIVE" | "PREVIEW";
    totalCalls: number;
    selfTotalCall: number;
    selfCallTotalDuration: number;
    selfTotalAnsweredCall: number;
    totalCampaignCalls: number;
     totalCampaignAnsweredCalls: number;
    totalCampaignCallDurations: number;
    totalInboundCalls: number;
    totalInboundCallDurations: number;
    totalVoicemails: number;
    totalMissedCalls: number;
    createdAt: Date;
    updatedAt: Date;
};