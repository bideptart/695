{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignTemplateSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const ICampaign_1 = __webpack_require__(/*! ./interfaces/ICampaign */ "./src/models/interfaces/ICampaign.ts");
const CampaignMemberSchema = new mongoose_1.Schema({
    user_uuid: { type: String, required: true },
    company_uuid: { type: String, default: null },
    first_name: { type: String, default: null },
    last_name: { type: String, default: null },
    username: { type: String, default: null },
    email: { type: String, default: null },
    extension: { type: String, default: null },
    role: { type: String, default: null },
    domain: { type: String, default: null },
}, { _id: false, strict: false });
exports.CampaignTemplateSchema = new mongoose_1.Schema({
    name: {
        type: String,
        required: true,
    },
    queue: {
        type: String,
        required: false,
    },
    domain: {
        type: String,
        required: false,
        default: null,
    },
    queue_extension: {
        type: String,
        required: false,
    },
    campaignType: {
        type: String,
        enum: Object.values(ICampaign_1.campaignTypeEnum),
        default: ICampaign_1.campaignTypeEnum.CALL,
    },
    campaignStatus: {
        type: String,
        enum: Object.values(ICampaign_1.campaignStatus),
        default: ICampaign_1.campaignStatus.NEW,
    },
    /* MCM_RESET_RESULTS: when the results were last reset; the engine's counters start here. */
    resultsResetAt: { type: Date, default: null },
    company_uuid: {
        type: String,
        required: false,
    },
    siteId: {
        type: String,
        default: null,
    },
    createdById: {
        type: String,
        required: false,
    },
    createdByName: {
        type: String,
        default: null,
    },
    updatedById: {
        type: String,
        default: null,
    },
    updatedByName: {
        type: String,
        default: null,
    },
    members: {
        type: [CampaignMemberSchema],
        default: null,
    },
    contactId: {
        type: [String],
        default: [],
    },
    groupId: {
        type: [String],
        default: [],
    },
    callerId: {
        type: [String],
        default: [],
    },
    agentDisposition: {
        type: [Object],
        default: null,
    },
    systemDisposition: {
        type: [Object],
        default: null,
    },
    script: {
        type: String,
        default: null,
    },
    description: {
        type: String,
        default: null,
    },
    rotateCallerId: {
        type: Boolean,
        default: true,
    },
    /* Only dial leads whose contact has consent on file (status GIVEN). */
    require_consent: {
        type: Boolean,
        default: false,
    },
    allowSkipping: {
        type: Boolean,
        default: true,
    },
    /* Dispositions an agent may choose when they skip a lead, as ids drawn
       from agentDisposition. Empty means a skip needs no reason. Recorded on
       the lead as lastSkipDispositionId, so a supervisor can tell "not
       qualified" from "call back later" instead of seeing one bare skip. */
    declineDispositions: {
        type: [String],
        default: [],
    },
    /* Preview only. When on, a lead whose contact names an owning agent
       (contact.system.extension) is offered only to that agent; leads with
       no owner go to anyone. Relationship selling and collections need this. */
    agentOwnedRecords: {
        type: Boolean,
        default: false,
    },
    agentScripting: {
        type: Boolean,
        default: true,
    },
    timezone: {
        type: String,
        default: 'America/New_York',
    },
    startDate: {
        type: Date,
        default: null,
    },
    endDate: {
        type: Date,
        default: null,
    },
    dialMethod: {
        type: String,
        enum: Object.values(ICampaign_1.campaignDialMethod),
        default: ICampaign_1.campaignDialMethod.PREDICTIVE,
    },
    dialerSetting: {
        preview_time: { type: Number, default: 30 },
        /* What happens when the preview countdown reaches zero. Today the
           timer simply stops and the lead sits on the agent's screen for
           ever, which is a dead end for the agent and a stuck lead for the
           campaign.
           RETURN_TO_POOL is the default and the safe answer: the lead goes
           back to be offered again and the agent is put Not Ready. DIAL
           places the call for the agent, which is a real option for ordinary
           sales calling but must never be used where the campaign depends on
           a person choosing to dial each number, because then nobody chose. */
        preview_timeout_action: {
            type: String,
            enum: ["RETURN_TO_POOL", "DIAL"],
            default: "RETURN_TO_POOL",
        },
        ringing_agent_time: { type: Number, default: 30 },
        wrapup_time: { type: Number, default: 30 },
        wrapup_mode: { type: String, default: "MANDATORY_TIMEOUT" },
        /* Seconds between the wrap-up ending and the next lead being
           offered. NO default on purpose: a campaign saved without it
           stores nothing, and the browser then reads the company's
           default (company-settings section campaign_timers). This
           subdocument is strict, so without this line the value the
           website sends would be dropped silently. */
        wait_after_call: { type: Number },
        max_ring_time: { type: Number, default: 30 },
        default_retry_period: { type: Number, default: 3 },
        default_retry_period_type: { type: String, default: "min" },
        /* A different wait per attempt: entry 0 is used after the first
           attempt, entry 1 after the second, and so on. Anything past the
           end, or an empty list, falls back to default_retry_period. */
        retry_ladder: { type: [Object], default: [] },
        /* A wait per call outcome: BUSY, NO_ANSWER, MACHINE, ABANDONED ->
           { period, unit }. Beats the ladder and the default when set. */
        retry_by_outcome: { type: Object, default: {} },
        max_attempt_per_record: { type: Number, default: 3 },
        /* MCM_DAY_CAP: at most this many attempts on one lead in one calendar day (0 = no daily cap). */
        max_attempts_per_day: { type: Number, default: 0 },
        /* MCM_PRIORITY: 1 (lowest) - 10 (highest); which campaign is served first when agents are shared. */
        priority: { type: Number, default: 5 },
        agent_contact_limit: { type: Number, default: 10 },
        answering_detection_machine: { type: Object, default: {} },
        auto_answering: { type: Object, default: { enable: false, timeout: 2 } },
        /* Pacing keys, same reason as CampaignModel: a strict subdocument
           drops what it does not name. */
        max_lines: { type: Number, default: 0 },
        max_calls_per_agent: { type: Number, default: 3 },
        target_abandon_rate: { type: Number, default: 3 },
        compliance_abandon_seconds: { type: Number, default: 2 },
        /* Predictive only: below this many active agents the campaign paces
           one call per free agent; and whether it may dial ahead at all. */
        min_agents_for_predictive: { type: Number, default: 5 },
        dial_ahead: { type: Boolean, default: true },
    },
    settings: {
        type: Object,
        default: {},
    },
}, {
    timestamps: true,
});
// The country this campaign calls into. Kept on the template too, so a
// campaign created from a template inherits its compliance rules instead of
// silently falling back to the safe default.
exports.CampaignTemplateSchema.add({
    country: { type: String, uppercase: true, trim: true, default: null },
});
exports.CampaignTemplateSchema.index({ name: "text", dialMethod: "text", campaignStatus: "text" });
exports.CampaignTemplateSchema.index({
    company_uuid: 1,
    "members.user_uuid": 1,
    created_at: -1
});
exports.CampaignTemplateSchema.index({
    createdById: 1,
    created_at: -1
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CampaignTemplateModel.ts?
}