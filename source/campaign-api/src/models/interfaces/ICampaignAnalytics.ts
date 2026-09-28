import { Types } from "mongoose";

export interface ICampaignAnalytics {
    _id?: string;
    company_uuid: string;
    // site_uuid: Types.ObjectId;
    campaignId: Types.ObjectId;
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
    answeredPercentage: number;
    pendingPercentage: number;
    rescheduledPercentage: number;
    notAnsweredPercentage: number;
    retriesPercentage: number;
    dncPercentage: number;
    createdAt: Date;
    updatedAt: Date;
};
