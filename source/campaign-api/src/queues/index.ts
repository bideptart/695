// queues/index.ts
import { Queue } from "bullmq";
import { isRedisEnabled, redisConnection } from "@/config/redis";

export const Queues = {
  DNC: isRedisEnabled
    ? new Queue("DncQueue", { connection: redisConnection })
    : null,
  LEAD: isRedisEnabled
    ? new Queue("LeadQueue", { connection: redisConnection })
    : null,
  CAMPAIGN_LEAD_ASSIGNMENT: isRedisEnabled
    ? new Queue("CampaignLeadAssignmentQueue", { connection: redisConnection })
    : null,
  CAMPAIGN_ANALYTICS_SYNC: isRedisEnabled
    ? new Queue("CampaignAnalyticsSyncQueue", { connection: redisConnection })
    : null,
  CAMPAIGN_DELETE_CLEANUP: isRedisEnabled
    ? new Queue("CampaignDeleteCleanupQueue", { connection: redisConnection })
    : null,
  // future queues go here
};
