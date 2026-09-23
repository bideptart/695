{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignSchema = void 0;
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
exports.CampaignSchema = new mongoose_1.Schema({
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
    /* The campaign's own queue record id: what a number's inbound rule
       points at when calls to the outgoing number go to the team. */
    queue_uuid: {
        type: String,
        default: null,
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
    /* Why a campaign is on PAUSE. USER: somebody pressed Pause. HOURS: the
       dialer engine stopped it because its calling hours ended, and will
       start it again on its own when they open. */
    /* USER: a person paused it. HOURS: the dialer paused it for its calling hours
       (and starts it again). SYSTEM: the dialer paused it because dials could not
       be placed (no credit, no carrier, routing down; pausedReason says which) -
       a person starts it again. */
    pausedBy: { type: String, enum: ["USER", "HOURS", "SYSTEM", null], default: null },
    /* Who closed the campaign: the engine/webhook when nothing was left to
       call (SYSTEM), or a person (USER). A campaign the system closed is
       started again when a label makes a lead workable after the fact. */
    completedBy: { type: String, enum: ["USER", "SYSTEM", null], default: null },
    pausedReason: { type: String, default: "" },
    pausedAt: { type: Date, default: null },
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
    /* The campaign's jurisdiction, ISO 3166-1 alpha-2.
       Two jobs: it selects the abandon rule, which is an aggregate and so
       can only be set per campaign; and it is the region hint for parsing
       lead numbers, without which a London landline stored as 2071234567
       is indistinguishable from a Maine one. Null means unknown, and
       unknown is treated conservatively rather than as the campaign's
       convenience. */
    country: {
        type: String,
        uppercase: true,
        trim: true,
        default: null,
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
        /* OPTIONAL | MANDATORY | MANDATORY_TIMEOUT | MANDATORY_FORCED_TIMEOUT |
           AGENT_REQUESTED - the same rules a queue's after_call.wrapup_prompt has. */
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
        /* Pacing. Declared here because this subdocument is strict: a key it
           does not name is dropped on the way in, without an error. The
           website sends all four, and the dialer reads them back off the
           campaign - without these lines the save succeeds, the admin's
           numbers are thrown away, and the dialer paces on defaults. */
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
exports.CampaignSchema.index({ name: "text", dialMethod: "text", campaignStatus: "text" });
exports.CampaignSchema.index({
    createdById: 1,
    created_at: -1
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CampaignModel.ts?
}