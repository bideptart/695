import { Queue } from "bullmq";
export declare const Queues: {
    DNC: Queue<any, any, string, any, any, string>;
    LEAD: Queue<any, any, string, any, any, string>;
    CAMPAIGN_LEAD_ASSIGNMENT: Queue<any, any, string, any, any, string>;
    CAMPAIGN_ANALYTICS_SYNC: Queue<any, any, string, any, any, string>;
    CAMPAIGN_DELETE_CLEANUP: Queue<any, any, string, any, any, string>;
};
