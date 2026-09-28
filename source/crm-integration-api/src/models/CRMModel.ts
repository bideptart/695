import mongoose, { Schema } from "mongoose";
import { ICRMAttributes } from "./request/ICRMAttributes";

export enum CRMType {
  HUBSPOT = "HUBSPOT",
  SALESFORCE = "SALESFORCE",
  PIPEDRIVE = "PIPEDRIVE",
  ZENDESK = "ZENDESK",
  ZAPIER = "ZAPIER",
  ZOHO = "ZOHO",
  MONDAY = "MONDAY",
  MS_TEAMS = "MS_TEAMS",
}

const SettingsSchema = new mongoose.Schema(
  {
    createNewContacts: { type: Boolean, default: false },
    contacts2WaySync: { type: Boolean, default: false },
    notesLogging: { type: Boolean, default: false },
    phoneAsContactName: { type: Boolean, default: false },
    syncCallLogs: { type: Boolean, default: false },
    outgoingCalls: { type: Boolean, default: false },
    incomingCalls: { type: Boolean, default: false },
    voicemail: { type: Boolean, default: false },
    log_calls_numbers: { type: Array<string>, default: false },
  },
  { _id: false }, // Prevents automatic _id in nested object
);

mongoose.set("debug", false); // Enables query logging
const CRMSchema: Schema<ICRMAttributes> = new mongoose.Schema(
  {
    companyId: { type: String, required: true },
    siteId: { type: String, default: null },
    createdById: { type: String, required: true }, // Reference to user
    type: {
      type: String,
      enum: CRMType,
      required: true,
    },
    settings: { type: SettingsSchema, default: () => ({}) },
  },
  {
    timestamps: true,
  },
);

export const CRMModel = mongoose.model("crm_integrations", CRMSchema);
