import { callNoteSchema } from "@/models/CallNotesModel";
import { CallNotesWithDispositionSchema } from "@/models/CallNotesWithDispositionModel";
import { CallScriptSchema } from "@/models/CallScriptModel";
import { CampaignAgentActivitySchema } from "@/models/CampaignAgentActivityModel";
import { CampaignAnalyticsSchema } from "@/models/CampaignAnalyticsModel";
import { CampaignCallLogSchema } from "@/models/CampaignCallLogModel";
import { CampaignEventLogSchema } from "@/models/CampaignEventLogModel";
import { CampaignMemberAnalyticsSchema } from "@/models/CampaignMemberAnalyticsModel";
import { CampaignSchema } from "@/models/CampaignModel";
import { CampaignNumberSchema } from "@/models/CampaignNumberModel";
import { CampaignTemplateSchema } from "@/models/CampaignTemplateModel";
import { CompanySchema } from "@/models/CompaniesModel";
import { contactGroupSchema } from "@/models/ContactGroupModel";
import { contactSchema } from "@/models/ContactModel";
import { DispositionSchema } from "@/models/DispositionModel";
import { DncNumberSchema } from "@/models/DncNumberModel";
import { EventTaskSchema } from "@/models/EventTaskModel";
import { GroupSchema } from "@/models/GroupModel";
import { ICallNote } from "@/models/interfaces/ICallNote";
import { ICallNotesWithDisposition } from "@/models/interfaces/ICallNotesWithDisposition";
import { ICallScript } from "@/models/interfaces/ICallScript";
import { ICampaign } from "@/models/interfaces/ICampaign";
import { ICampaignAgentActivity } from "@/models/interfaces/ICampaignAgentActivity";
import { ICampaignAnalytics } from "@/models/interfaces/ICampaignAnalytics";
import { ICampaignCallLog } from "@/models/interfaces/ICampaignCallLog";
import { ICampaignEventLog } from "@/models/interfaces/ICampaignEventLog";
import { ICampaignMemberAnalytics } from "@/models/interfaces/ICampaignMemberAnalytics";
import { ICampaignNumber } from "@/models/interfaces/ICampaignNumber";
import { ICompany } from "@/models/interfaces/ICompany";
import { IContactGroup } from "@/models/interfaces/IContactGroup";
import { IContactNew } from "@/models/interfaces/IContact";
import { IDisposition } from "@/models/interfaces/IDisposition";
import { IDncNumber } from "@/models/interfaces/IDncNumber";
import { IEventTask } from "@/models/interfaces/IEventTask";
import { IGroup } from "@/models/interfaces/IGroup";
import { ILead } from "@/models/interfaces/ILead";
import { ILiveCall } from "@/models/interfaces/ILiveCall";
import { IMemberCallAnalytics } from "@/models/interfaces/IMemberCallAnalytics";
import { IQueue } from "@/models/interfaces/IQueue";
import { IQueueAgent } from "@/models/interfaces/IQueueAgent";
import { IQueueMember } from "@/models/interfaces/IQueueMember";
import { IQueueTier } from "@/models/interfaces/IQueueTier";
import { IUserSession } from "@/models/interfaces/IUserSession";
import { LeadSchema } from "@/models/LeadModel";
import { LiveCallSchema } from "@/models/LiveCallModel";
import { MemberCallAnalyticsSchema } from "@/models/MemberCallAnalyticsModel";
import { QueueAgentSchema } from "@/models/QueueAgentModel";
import { QueueMemberSchema } from "@/models/QueueMemberModel";
import { QueueSchema } from "@/models/QueueModel";
import { QueueTemplateSchema } from "@/models/QueueTemplateModel";
import { QueueTierSchema } from "@/models/QueueTierModel";
import { UserSessionSchema } from "@/models/UserSessionModel";
import { Connection } from "mongoose";

export const loadTenantModels = (conn: Connection) => {
    if (conn.models.Contact) return; // already loaded

    // IMPORT ALL TENANT SCHEMAS
    (
        conn.model<ILead>("Lead", LeadSchema),
        conn.model<ICallScript>("call_script", CallScriptSchema),
        conn.model<IDisposition>("Disposition", DispositionSchema));
    conn.model<IGroup>("group", GroupSchema);
    conn.model<ICampaignNumber>("campaign_number", CampaignNumberSchema);
    conn.model<ICampaignCallLog>("campaign_call_logs", CampaignCallLogSchema)
    conn.model<ICallNote>("call_note", callNoteSchema);
    conn.model<IDncNumber>("dnc_number", DncNumberSchema);
    conn.model<IContactNew>("contact", contactSchema);
    conn.model<ICallNotesWithDisposition>("call_notes_with_disposition", CallNotesWithDispositionSchema);
    conn.model<IContactGroup>("contact_group", contactGroupSchema);
};

export const loadMainModels = (conn: Connection) => {
    // if (conn.models.Contact) return; // already loaded

    // IMPORT ALL MAIN SCHEMAS
    conn.model<ICompany>("Company", CompanySchema);
    conn.model<ICampaign>("campaign", CampaignSchema);
    conn.model<ICampaign>("campaign_template", CampaignTemplateSchema);
    conn.model<IDncNumber>("dnc_number", DncNumberSchema);
    conn.model<IUserSession>("user_session", UserSessionSchema);
    conn.model<ICampaignAnalytics>("campaign_analytics", CampaignAnalyticsSchema);
    conn.model<ICampaignMemberAnalytics>("campaign_member_analytics", CampaignMemberAnalyticsSchema);
    conn.model<ICampaignAgentActivity>("campaign_agent_activity", CampaignAgentActivitySchema);
    conn.model<IMemberCallAnalytics>("member_call_analytics", MemberCallAnalyticsSchema);
    conn.model<ILiveCall>("LiveCall", LiveCallSchema);
    conn.model<ICampaignEventLog>("campaign_event_logs", CampaignEventLogSchema);
    conn.model<IEventTask>("event_tasks", EventTaskSchema);
    conn.model<IQueue>("queues", QueueSchema);
    conn.model<IQueue>("queue_templates", QueueTemplateSchema);
    conn.model<IQueueAgent>("Agent", QueueAgentSchema);
    conn.model<IQueueMember>("Member", QueueMemberSchema);
    conn.model<IQueueTier>("Tier", QueueTierSchema);
};
