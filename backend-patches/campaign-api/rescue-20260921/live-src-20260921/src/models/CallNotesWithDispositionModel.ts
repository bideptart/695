{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CallNotesWithDispositionSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const NoteEntrySchema = new mongoose_1.Schema({
    note: { type: String, required: true },
    name: { type: String, required: true },
    extension: { type: String, required: true },
    user_uuid: { type: String, required: true },
    source: {
        type: String,
        required: true,
        enum: ['CALL', 'LEAD', 'CONTACT', 'QUEUE'],
        uppercase: true,
        trim: true
    },
    createdAt: { type: Date, default: Date.now }
});
const AgentDispositionSchema = new mongoose_1.Schema({
    _id: { type: String, required: true },
    disposition: { type: String, required: true },
    fullName: { type: String, required: true },
    extension: { type: String, required: true },
    user_uuid: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
});
exports.CallNotesWithDispositionSchema = new mongoose_1.Schema({
    company_uuid: {
        type: String,
        default: null
    },
    siteId: {
        type: String,
        default: null,
    },
    contactId: {
        type: mongoose_1.Schema.Types.ObjectId,
        default: null,
        index: true
    },
    sipCallId: {
        type: String,
        default: null,
        index: true
    },
    campaignNumberId: {
        type: mongoose_1.Schema.Types.ObjectId,
        default: null,
    },
    queueUuid: {
        type: mongoose_1.Schema.Types.ObjectId,
        default: null
    },
    callbackScheduledDate: {
        type: Date,
        default: null
    },
    source: {
        type: String,
        enum: ['CALL', 'LEAD', 'CONTACT', 'QUEUE'],
        default: 'CALL',
    },
    serviceDetail: {
        type: Object,
        default: {},
    },
    contactName: { type: String, default: null },
    contactPhone: { type: String, default: null },
    contactEmail: { type: String, default: null },
    notes: {
        type: [NoteEntrySchema],
        default: [],
    },
    disposition: {
        type: AgentDispositionSchema,
        default: null,
    },
    client_uuid: {
        type: String,
        default: null
    },
    wrap_up_start_time: {
        type: Date,
        default: null
    },
    wrap_up_end_time: {
        type: Date,
        default: null
    },
    /* What the agent filled into the call script's questions on this
       call, keyed by the question's key: {"consent": true, "plan": "Gold"}.
       Merged key by key on save (dotted $set paths), never replaced -
       which is why the default is an empty object and not null: a
       dotted $set cannot create a field inside null. */
    script_answers: {
        type: Object,
        default: () => ({})
    },
    /* script-answers-report:scriptId:begin */
    /* The call script that was open on this call (a call_script id).
       The answers report reads every row of a script through it; a row
       saved before this field existed has null here and is found through
       the campaign or queue that used the script instead. */
    scriptId: {
        type: String,
        default: null,
        index: true
    },
    /* script-answers-report:scriptId:end */
}, {
    timestamps: true,
    strict: false,
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CallNotesWithDispositionModel.ts?
}