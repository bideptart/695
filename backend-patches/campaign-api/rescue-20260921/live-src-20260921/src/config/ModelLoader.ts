{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.loadMainModels = exports.loadTenantModels = void 0;
/* models/QueueCallbackModel (tsc output, inlined: the bundle has no module for it) */
const QueueCallbackSchema = (() => {
    const exports = {};
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
/* The queue picker writes these rows and owns their shape; this side only
   lists them and closes them. strict:false keeps any field a newer picker
   adds, and there is no version key because the picker never expects one. */
exports.QueueCallbackSchema = new mongoose_1.Schema({
    _id: { type: String, required: true },
    queue_id: { type: String, required: true, index: true },
    queue_name: { type: String, default: '' },
    queue_exten: { type: String, default: '' },
    domain: { type: String, default: '' },
    company_uuid: { type: String, default: '', index: true },
    number: { type: String, default: '' },
    caller_name: { type: String, default: '' },
    caller_number: { type: String, default: '' },
    did: { type: String, default: '' },
    requested_at: { type: Number, default: 0 },
    first_seen: { type: Number, default: 0 },
    position_at_request: { type: Number, default: 0 },
    wait_so_far: { type: Number, default: 0 },
    skills: { type: [String], default: [] },
    priority: { type: Number, default: 5 },
    status: { type: String, default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    max_attempts: { type: Number, default: 3 },
    retry_after_seconds: { type: Number, default: 900 },
    expires_at: { type: Number, default: 0 },
    next_attempt_at: { type: Number, default: 0 },
    last_attempt_at: { type: Number, default: 0 },
    dial_deadline: { type: Number, default: 0 },
    original_call_uuid: { type: String, default: '' },
    return_call_uuid: { type: String, default: '' },
    return_sip_call_id: { type: String, default: '' },
    agent: { type: String, default: '' },
    outcome: { type: String, default: '' },
    by: { type: String, default: '' },
    updated_at: { type: Number, default: 0 },
}, { strict: false, versionKey: false, collection: 'queue_callbacks' });
exports.QueueCallbackSchema.index({ company_uuid: 1, status: 1, first_seen: 1 });
//# sourceMappingURL=QueueCallbackModel.js.map
    return exports.QueueCallbackSchema;
})();
const CallNotesModel_1 = __webpack_require__(/*! @/models/CallNotesModel */ "./src/models/CallNotesModel.ts");
const CallNotesWithDispositionModel_1 = __webpack_require__(/*! @/models/CallNotesWithDispositionModel */ "./src/models/CallNotesWithDispositionModel.ts");
const CallScriptModel_1 = __webpack_require__(/*! @/models/CallScriptModel */ "./src/models/CallScriptModel.ts");
const CampaignAgentActivityModel_1 = __webpack_require__(/*! @/models/CampaignAgentActivityModel */ "./src/models/CampaignAgentActivityModel.ts");
const CampaignAnalyticsModel_1 = __webpack_require__(/*! @/models/CampaignAnalyticsModel */ "./src/models/CampaignAnalyticsModel.ts");
const CampaignCallLogModel_1 = __webpack_require__(/*! @/models/CampaignCallLogModel */ "./src/models/CampaignCallLogModel.ts");
const CampaignEventLogModel_1 = __webpack_require__(/*! @/models/CampaignEventLogModel */ "./src/models/CampaignEventLogModel.ts");
const CampaignMemberAnalyticsModel_1 = __webpack_require__(/*! @/models/CampaignMemberAnalyticsModel */ "./src/models/CampaignMemberAnalyticsModel.ts");
const CampaignModel_1 = __webpack_require__(/*! @/models/CampaignModel */ "./src/models/CampaignModel.ts");
const CampaignNumberModel_1 = __webpack_require__(/*! @/models/CampaignNumberModel */ "./src/models/CampaignNumberModel.ts");
const CampaignTemplateModel_1 = __webpack_require__(/*! @/models/CampaignTemplateModel */ "./src/models/CampaignTemplateModel.ts");
const CompaniesModel_1 = __webpack_require__(/*! @/models/CompaniesModel */ "./src/models/CompaniesModel.ts");
const ContactGroupModel_1 = __webpack_require__(/*! @/models/ContactGroupModel */ "./src/models/ContactGroupModel.ts");
const ContactModel_1 = __webpack_require__(/*! @/models/ContactModel */ "./src/models/ContactModel.ts");
const DispositionModel_1 = __webpack_require__(/*! @/models/DispositionModel */ "./src/models/DispositionModel.ts");
const SkillModel_1 = __webpack_require__(/*! @/models/SkillModel */ "./src/models/SkillModel.ts");
const SkillCategoryModel_1 = __webpack_require__(/*! @/models/SkillCategoryModel */ "./src/models/SkillCategoryModel.ts");
const UserSkillModel_1 = __webpack_require__(/*! @/models/UserSkillModel */ "./src/models/UserSkillModel.ts");
const DncNumberModel_1 = __webpack_require__(/*! @/models/DncNumberModel */ "./src/models/DncNumberModel.ts");
const EventTaskModel_1 = __webpack_require__(/*! @/models/EventTaskModel */ "./src/models/EventTaskModel.ts");
const GroupModel_1 = __webpack_require__(/*! @/models/GroupModel */ "./src/models/GroupModel.ts");
const LeadModel_1 = __webpack_require__(/*! @/models/LeadModel */ "./src/models/LeadModel.ts");
const LiveCallModel_1 = __webpack_require__(/*! @/models/LiveCallModel */ "./src/models/LiveCallModel.ts");
const MemberCallAnalyticsModel_1 = __webpack_require__(/*! @/models/MemberCallAnalyticsModel */ "./src/models/MemberCallAnalyticsModel.ts");
const QueueAgentModel_1 = __webpack_require__(/*! @/models/QueueAgentModel */ "./src/models/QueueAgentModel.ts");
const AgentStatusHistoryModel_1 = __webpack_require__(/*! @/models/AgentStatusHistoryModel */ "./src/models/AgentStatusHistoryModel.ts");
/* models/CompanyQueueSettingsModel (tsc output, inlined: the bundle has no module for it) */
const CompanyQueueSettingsModel_1 = (() => {
    const exports = {};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompanyQueueSettingsSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.CompanyQueueSettingsSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true, unique: true, index: true },
    disconnect_grace_seconds: { type: Number, default: null },
    updated_by: { type: String, default: "" },
}, {
    collection: "company_queue_settings",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});

    return exports;
})();
const CampaignPreviewEventModel_1 = __webpack_require__(/*! @/models/CampaignPreviewEventModel */ "./src/models/CampaignPreviewEventModel.ts");
const AgentScheduleModel_1 = __webpack_require__(/*! @/models/AgentScheduleModel */ "./src/models/AgentScheduleModel.ts");
const CompanyDutySettingsModel_1 = __webpack_require__(/*! @/models/CompanyDutySettingsModel */ "./src/models/CompanyDutySettingsModel.ts");
const TimeOffRequestModel_1 = __webpack_require__(/*! @/models/TimeOffRequestModel */ "./src/models/TimeOffRequestModel.ts");
const AgentDayRollupModel_1 = __webpack_require__(/*! @/models/AgentDayRollupModel */ "./src/models/AgentDayRollupModel.ts");
const QueueMemberModel_1 = __webpack_require__(/*! @/models/QueueMemberModel */ "./src/models/QueueMemberModel.ts");
const QueueModel_1 = __webpack_require__(/*! @/models/QueueModel */ "./src/models/QueueModel.ts");
const QueueTemplateModel_1 = __webpack_require__(/*! @/models/QueueTemplateModel */ "./src/models/QueueTemplateModel.ts");
const QueueTierModel_1 = __webpack_require__(/*! @/models/QueueTierModel */ "./src/models/QueueTierModel.ts");
const UserSessionModel_1 = __webpack_require__(/*! @/models/UserSessionModel */ "./src/models/UserSessionModel.ts");
const loadTenantModels = (conn) => {
    if (conn.models.Contact)
        return; // already loaded
    // IMPORT ALL TENANT SCHEMAS
    (conn.model("Lead", LeadModel_1.LeadSchema),
        conn.model("call_script", CallScriptModel_1.CallScriptSchema),
        conn.model("Disposition", DispositionModel_1.DispositionSchema));
    conn.model("group", GroupModel_1.GroupSchema);
    conn.model("Skill", SkillModel_1.SkillSchema);
    conn.model("SkillCategory", SkillCategoryModel_1.SkillCategorySchema);
    conn.model("UserSkill", UserSkillModel_1.UserSkillSchema);
    conn.model("campaign_number", CampaignNumberModel_1.CampaignNumberSchema);
    conn.model("campaign_call_logs", CampaignCallLogModel_1.CampaignCallLogSchema);
    conn.model("call_note", CallNotesModel_1.callNoteSchema);
    conn.model("dnc_number", DncNumberModel_1.DncNumberSchema);
    conn.model("contact", ContactModel_1.contactSchema);
    conn.model("call_notes_with_disposition", CallNotesWithDispositionModel_1.CallNotesWithDispositionSchema);
    conn.model("contact_group", ContactGroupModel_1.contactGroupSchema);
};
exports.loadTenantModels = loadTenantModels;
const loadMainModels = (conn) => {
    // if (conn.models.Contact) return; // already loaded
    // IMPORT ALL MAIN SCHEMAS
    conn.model("Company", CompaniesModel_1.CompanySchema);
    conn.model("campaign", CampaignModel_1.CampaignSchema);
    conn.model("campaign_template", CampaignTemplateModel_1.CampaignTemplateSchema);
    conn.model("dnc_number", DncNumberModel_1.DncNumberSchema);
    conn.model("user_session", UserSessionModel_1.UserSessionSchema);
    conn.model("campaign_analytics", CampaignAnalyticsModel_1.CampaignAnalyticsSchema);
    conn.model("campaign_member_analytics", CampaignMemberAnalyticsModel_1.CampaignMemberAnalyticsSchema);
    conn.model("campaign_agent_activity", CampaignAgentActivityModel_1.CampaignAgentActivitySchema);
    conn.model("member_call_analytics", MemberCallAnalyticsModel_1.MemberCallAnalyticsSchema);
    conn.model("LiveCall", LiveCallModel_1.LiveCallSchema);
    conn.model("campaign_event_logs", CampaignEventLogModel_1.CampaignEventLogSchema);
    conn.model("event_tasks", EventTaskModel_1.EventTaskSchema);
    conn.model("queues", QueueModel_1.QueueSchema);
    conn.model("queue_templates", QueueTemplateModel_1.QueueTemplateSchema);
    conn.model("Agent", QueueAgentModel_1.QueueAgentSchema);
    conn.model("agent_status_history", AgentStatusHistoryModel_1.AgentStatusHistorySchema);
    conn.model("company_queue_settings", CompanyQueueSettingsModel_1.CompanyQueueSettingsSchema);
    conn.model("campaign_preview_events", CampaignPreviewEventModel_1.CampaignPreviewEventSchema);
    conn.model("agent_schedule", AgentScheduleModel_1.AgentScheduleSchema);
    conn.model("company_duty_settings", CompanyDutySettingsModel_1.CompanyDutySettingsSchema);
    conn.model("time_off_request", TimeOffRequestModel_1.TimeOffRequestSchema);
    conn.model("agent_day_rollups", AgentDayRollupModel_1.AgentDayRollupSchema);
    conn.model("Member", QueueMemberModel_1.QueueMemberSchema);
    conn.model("Tier", QueueTierModel_1.QueueTierSchema);
    conn.model("queue_callbacks", QueueCallbackSchema);
};
exports.loadMainModels = loadMainModels;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/config/ModelLoader.ts?
}