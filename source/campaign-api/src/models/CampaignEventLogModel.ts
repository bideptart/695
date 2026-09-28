import { Schema } from "mongoose";
import { ICampaignEventLog } from "./interfaces/ICampaignEventLog";

export const CampaignEventLogSchema: Schema<ICampaignEventLog> = new Schema(
  {
    campaignDetail: {
      type: Object,
      default: {},
    },
    userDetail: {
      type: [Schema.Types.Mixed],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

CampaignEventLogSchema.index({ "campaignDetail.campaignId": 1 });
CampaignEventLogSchema.index({ "campaignDetail.companyId": 1 });
CampaignEventLogSchema.index({
  "campaignDetail.campaignId": 1,
  "userDetail.user_uuid": 1,
});
