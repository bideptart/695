import { Connection } from "mongoose";
import { CallHistorySchema } from "@/models/tenant/CallHistoryModel";
import { callNoteSchema } from "@/models/tenant/CallNotesModel";
import { CampaignNumberAssignmentSchema } from "@/models/tenant/CampaignNumberAssignmentModel";
import { CampaignNumberSchema } from "@/models/tenant/CampaignNumberModel";
import { contactActivitySchema } from "@/models/tenant/ContactActivity";
import { contactGroupSchema, ensureContactGroupIndexes } from "@/models/tenant/ContactGroupModel";
import { contactSchema } from "@/models/tenant/ContactModel";
import { DncNumberSchema } from "@/models/tenant/DncNumberModel";
import { BlockedNumberSchema, ensureBlockedNumberIndexes } from "@/models/tenant/BlockedNumberModel";
import { IBlockedNumber } from "@/models/request/tenant/IBlockedNumber";
import { LiveCallSchema } from "@/models/tenant/LiveCallModel";
import { ICallHistory } from "@/models/request/tenant/ICallHistory";
import { ICallNoteAttributes } from "@/models/request/tenant/ICallNoteAttributes";
import { ICampaignNumberAssignmentAttributes } from "@/models/request/tenant/ICampaignNumberAssignmentAttributes";
import { ICampaignNumberAttributes } from "@/models/request/tenant/ICampaignNumberAttributes";
import { IContactActivityAttributes } from "@/models/request/tenant/IContactActivityAttributes";
import { IContactGroup } from "@/models/request/tenant/IContactGroup";
import { IContactNew } from "@/models/request/tenant/IContact";
import { IDncNumber } from "@/models/request/tenant/IDncNumber";

type TenantRegistryItem = {
  modelName: string;
  register: (conn: Connection) => void;
};

export const tenantModelRegistry: TenantRegistryItem[] = [
  {
    modelName: "call_history",
    register: (conn) => conn.model<ICallHistory>("call_history", CallHistorySchema),
  },
  {
    modelName: "dnc_number",
    register: (conn) => conn.model<IDncNumber>("dnc_number", DncNumberSchema),
  },
  {
    modelName: "contact_group",
    register: (conn) => {
      conn.model<IContactGroup>("contact_group", contactGroupSchema);
      ensureContactGroupIndexes(conn);
    },
  },
  {
    modelName: "contact",
    register: (conn) => conn.model<IContactNew>("contact", contactSchema),
  },
  {
    modelName: "call_notes",
    register: (conn) => conn.model<ICallNoteAttributes>("call_notes", callNoteSchema),
  },
  {
    modelName: "campaign_numbers",
    register: (conn) => conn.model<ICampaignNumberAttributes>("campaign_numbers", CampaignNumberSchema),
  },
  {
    modelName: "campaign_number_assignments",
    register: (conn) =>
      conn.model<ICampaignNumberAssignmentAttributes>(
        "campaign_number_assignments",
        CampaignNumberAssignmentSchema,
      ),
  },
  {
    modelName: "contact_activitys",
    register: (conn) => conn.model<IContactActivityAttributes>("contact_activitys", contactActivitySchema),
  },
  {
    modelName: "blocked_number",
    register: (conn) => {
      conn.model<IBlockedNumber>("blocked_number", BlockedNumberSchema);
      ensureBlockedNumberIndexes(conn);
    },
  },
  {
    modelName: "live_calls",
    register: (conn) => conn.model<any>("live_calls", LiveCallSchema),
  },
];

export const registerTenantModels = (conn: Connection): boolean => {
  let didRegisterAny = false;

  tenantModelRegistry.forEach(({ modelName, register }) => {
    if (!conn.models[modelName]) {
      register(conn);
      didRegisterAny = true;
    }
  });

  return didRegisterAny;
};
