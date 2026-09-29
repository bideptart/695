{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignNumberSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const NoteEntrySchema = new mongoose_1.Schema({
    note: { type: String, required: true },
    name: { type: String, required: true },
    extension: { type: String, required: true },
    user_uuid: { type: String, required: true },
    source: {
        type: String,
        required: true,
        enum: ['CALL', 'LEAD', 'CONTACT'],
        uppercase: true,
        trim: true
    },
    createdAt: { type: Date, default: Date.now }
});
exports.CampaignNumberSchema = new mongoose_1.Schema({
    campaignId: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'campaigns',
        required: true,
    },
    campaignDetail: {
        type: Object,
        default: {},
    },
    company_uuid: {
        type: String,
        required: true,
    },
    createdById: {
        type: String,
        required: true,
    },
    contactId: {
        type: mongoose_1.Schema.Types.ObjectId,
        // ref: 'lead',
        required: true
    },
    contactName: {
        type: String,
        required: true,
    },
    contactEmail: {
        type: String,
        required: false,
        default: null
    },
    contactNumber: {
        type: String,
        required: true,
    },
    didNumber: {
        type: String,
        default: null
    },
    contactNumberType: {
        type: String,
        default: null,
    },
    /* MCM_LEAD_FIELDS: the file's other columns, copied from the contact. */
    fields: { type: Object, default: {} },
    startExecutionDate: {
        type: Date,
        required: false,
        default: Date.now
    },
    requestStatus: {
        type: String,
        enum: [
            'SCHEDULED',
            'IN_PROCESS',
            'PAUSED',
            'CANCELLED',
            'INSUFFICIENT_CREDIT',
            'ERROR',
            'COMPLETED',
            'ATTEMPT_LIMIT_EXHAUSTED',
            'CALLBACK_SCHEDULED',
            'NO_CONSENT'
        ],
        required: false,
        default: 'SCHEDULED'
    },
    assignedTo: {
        type: String,
        default: null,
    },
    reservedTo: {
        type: String,
        default: null,
    },
    reservedAt: {
        type: Date,
        default: null,
    },
    reservationExpiresAt: {
        type: Date,
        default: null,
    },
    /* Why this lead is not callable yet, in the words shown to the agent and
       the supervisor — e.g. "It is 6:12 am for this number (America/Denver)".
       The schema is strict, so until this was declared every write of it was
       silently dropped and the reason never reached anyone. */
    dialerHeldReason: {
        type: String,
        default: null,
    },
    /* When the dialer claimed this lead. Written by the engine since 6 Sep and
       dropped by the same strict-schema rule that swallowed dialerHeldReason;
       declared here so the engine's claim write is honest end to end. */
    dialerClaimedAt: {
        type: Date,
        default: null,
    },
    /* MCM_DAY_CAP counters: attempts on the calendar day attemptsDayKey (UTC). */
    attemptsDayKey: { type: String, default: null },
    attemptsToday: { type: Number, default: 0 },
    /* Why an agent stopped holding this lead, and how long they had it.
       The screen has always sent both; nothing read them, so a supervisor
       could not tell a deliberate decline from a countdown running out,
       nor how long agents sit on records. Declared here first, because on
       a strict schema an undeclared field is dropped without a word. */
    lastSkipStatus: {
        type: String,
        enum: ["SKIPPED", "NOT_DIALED"],
        default: null,
    },
    lastSkipDwellSeconds: {
        type: Number,
        default: null,
    },
    /* The reason the agent gave when they skipped, when the campaign asks
       for one. Both stored so the report still reads if the disposition is
       later renamed or deleted. */
    lastSkipDispositionId: { type: String, default: null },
    lastSkipDispositionName: { type: String, default: null },
    /* Copied from the contact when the lead is made, like consent.
       previewOnly: the server dialer must never ring this one; it is shown
       to an agent to place by hand even on a progressive campaign.
       ownerExtension: the agent who owns the relationship, honoured when the
       campaign has agentOwnedRecords on. */
    previewOnly: { type: Boolean, default: false },
    ownerExtension: { type: String, default: null },
    /* The one skill this lead names (the upload's skill column, resolved
       to the tenant's skills at import). The dialer and the preview feed
       filter on the id; the name is for the screen. Declared because the
       schema is strict: an undeclared field is dropped without a word. */
    required_skill_id: { type: String, default: null },
    required_skill_name: { type: String, default: null },
    /* What the routing record of the lead's last call said about that
       skill: matched at the bar, relaxed before a person was found, or
       none asked for. Stamped by the outcome webhook when the report
       carries the record; the call log's "Skill match" filter reads it. */
    skillMatch: { type: String, enum: ["matched", "relaxed", "none"], default: null },
    /* How many calls in a row for this lead never reached the number (a
       carrier 503, a router refusal, a cancel before it rang). Those do not
       spend one of the lead's attempts; they retry on their own ladder and
       the lead is parked once there have been MAX_UNREACHED_RETRIES of them.
       Reset to 0 by the first call that does reach the number. Declared
       because the schema is strict: an undeclared field is dropped without a
       word. */
    unreachedAttempts: { type: Number, default: 0 },
    dialerUnreachedReason: { type: String, default: null },
    // leadStatus: {
    //     type: String,
    //     enum: Object.values(statusEnum),
    //     required: true,
    //     default: statusEnum.PENDING,
    // },
    billSec: {
        type: Number,
        default: 0
    },
    duration: {
        type: Number,
        default: 0
    },
    callEndTime: {
        type: Date,
        default: null,
    },
    sipcallDetail: {
        type: [Object],
        default: null,
    },
    disposition: {
        type: Object,
        default: {
            name: null,
            extension: null,
            uuid: null,
            disposition: "No Disposition",
            createdAt: null,
        }
    },
    notes: {
        type: [NoteEntrySchema],
        default: [],
    },
    isVoicemail: { type: Boolean, default: false },
    recordfile: { type: String, default: null },
    transcriptedFile: { type: String, default: null },
    systemDisposition: {
        type: String,
        default: null
    },
    hangupCause: {
        type: String,
        default: null
    },
    agentActivity: {
        type: [Object],
        default: null,
    },
    callDeclinedByAgent: {
        type: [Object],
        default: null,
    },
    remainingCallAttempts: {
        type: Number,
        default: 1
    },
    totalCallAttempts: {
        type: Number,
        default: 0
    },
    isDnc: {
        type: Boolean,
        default: false,
    },
    /* Copied from the contact when the lead is made. A campaign that
       requires consent only dials GIVEN. */
    consent: {
        status: { type: String, enum: ["GIVEN", "REFUSED", "UNKNOWN"], default: "UNKNOWN" },
        date: { type: Date, default: null },
        source: { type: String, default: null },
    },
    errorResponse: {
        type: String,
        default: null,
    },
    cost: {
        type: String,
        default: '0.00'
    },
    /* What the agent filled into the call script's questions for this
       lead, keyed by the question's key. Merged key by key from every
       call's disposition save, so a later call adds to it and never
       wipes what an earlier one recorded. The default is an empty
       object, not null: the merge is a dotted $set, which cannot
       create a field inside null. */
    script_answers: {
        type: Object,
        default: () => ({})
    },
}, {
    timestamps: true,
});
exports.CampaignNumberSchema.index({ company_uuid: 1 });
exports.CampaignNumberSchema.index({ campaignId: 1, required_skill_id: 1 });
exports.CampaignNumberSchema.index({ campaignId: 1, reservedTo: 1, reservationExpiresAt: 1 });
exports.CampaignNumberSchema.index({
    campaignId: 1,
    company_uuid: 1,
    assignedTo: 1,
    requestStatus: 1,
    isDnc: 1,
    startExecutionDate: 1,
});
exports.CampaignNumberSchema.index({
    campaignId: 1,
    company_uuid: 1,
    reservedTo: 1,
    reservationExpiresAt: 1,
    isDnc: 1,
});
exports.CampaignNumberSchema.index({
    campaignId: 1,
    company_uuid: 1,
    requestStatus: 1,
    isDnc: 1,
    startExecutionDate: 1,
});
exports.CampaignNumberSchema.index({
    company_uuid: 1,
    contactNumber: 1,
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CampaignNumberModel.ts?
}