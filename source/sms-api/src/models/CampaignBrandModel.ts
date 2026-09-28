import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { IBrandAICampaignBrandAttributesttributes } from "./request/ICampaignBrandAttributes";
const contactSchema = new mongoose.Schema<IBrandAICampaignBrandAttributesttributes>(
  {
    uuid: {
      type: String,
      required: true,
      unique: true,
      default: uuidv4,
    },
    companyUuid: { type: String, required: true },
    siteUuid: { type: String, default: null },
    creatorUuid: { type: String, required: true },
    brandId: { type: String, required: true },
    campaignId: { type: String, default: null },
    brandName: { type: String, default: null },
    resellerName: { type: String, default: null },
    upstreamCnpName: { type: String, default: null },
    usecase: { type: String, required: true },
    subUsecases: { type: [String], default: [] },
    resellerId: { type: String, default: null },
    description: { type: String, required: true },
    embeddedLink: { type: Boolean, default: false },
    embeddedPhone: { type: Boolean, default: false },
    termsAndConditions: { type: Boolean, default: false },
    numberPool: { type: Boolean, default: false },
    ageGated: { type: Boolean, default: false },
    directLending: { type: Boolean, default: false },
    subscriberOptin: { type: Boolean, default: false },
    subscriberOptout: { type: Boolean, default: false },
    subscriberHelp: { type: Boolean, default: false },
    sample1: { type: String, default: null },
    messageFlow: { type: String, default: null },
    helpMessage: { type: String, default: null },
    mnoIds: { type: [Number], default: [] },
    referenceId: { type: String, default: null },
    autoRenewal: { type: Boolean, default: true },
    tag: { type: [String], default: [] },
    optinKeywords: { type: String, default: null },
    optoutKeywords: { type: String, default: null },
    helpKeywords: { type: String, default: null },
    optinMessage: { type: String, default: null },
    optoutMessage: { type: String, default: null },
    privacyPolicyLink: { type: String, default: null },
    termsAndConditionsLink: { type: String, default: null },
    embeddedLinkSample: { type: String, default: null }

  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);



export const CampaignBrandModel = mongoose.model<IBrandAICampaignBrandAttributesttributes>("campaign_brands", contactSchema);
