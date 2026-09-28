import mongoose, { Schema } from "mongoose";
import { ICrmTokenAttributes } from "./request/ICrmTokenAttributes";
import { CRMType } from "./CRMModel";

const CRMSchema: Schema<ICrmTokenAttributes> = new mongoose.Schema(
  {
    companyId: { type: String, required: false },
    siteId: { type: String, default: null },
    userId: { type: String, required: true }, // Reference to user
    domain: { type: String, default: null }, // Reference to user
    accessToken: { type: String, required: true },
    refreshToken: { type: String, required: true },
    expiredAt: { type: Date, required: true },
    type: {
      type: String,
      enum: CRMType,
      required: true,
      default: "HUBSPOT",
    },
    tokenInfo: { type: Schema.Types.Mixed, required: true },
    subscription: { type: Schema.Types.Mixed },
    lastSyncedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

const modelName = "crm_tokens";

export const CrmTokenModel = mongoose.model<ICrmTokenAttributes>(
  modelName,
  CRMSchema,
);
