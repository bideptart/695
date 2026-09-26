import { Types } from "mongoose";
export interface ICampaignMemberAnalytics {
    _id?: string;
    company_uuid: string;
    campaignId: Types.ObjectId;
    user_uuid: string;
    type: "PREDICTIVE" | "PROGRESSIVE" | "PREVIEW";
    assignedLeads: number;
    dialedLeads: number;
    answeredLeads: number;
    pendingLeads: number;
    totalCallRescheduled: number;
    totalCallDuration: number;
    totalCallNotAnswered: number;
    totalRetries: number;
    retriedLeads: number;
    totalDnc: number;
    dialedPercentage: number;
    answeredPercentage: number;
    pendingPercentage: number;
    rescheduledPercentage: number;
    notAnsweredPercentage: number;
    retriesPercentage: number;
    dncPercentage: number;
    createdAt: Date;
    updatedAt: Date;
}
