{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.QueueAgentSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.QueueAgentSchema = new mongoose_1.Schema({
    instance_id: {
        type: String,
        default: 'single_box',
        required: true
    },
    queue_uuid: {
        type: mongoose_1.Schema.Types.ObjectId,
        index: true,
        default: null
    },
    name: {
        type: String,
        trim: true
    },
    user_detail: {
        type: mongoose_1.Schema.Types.Mixed,
        default: {}
    },
    type: {
        type: String,
        default: 'callback'
    },
    contact: {
        type: String,
        default: 'user/1000@default',
        set: (v) => {
            // If contact looks like a pure phone number, we prepend '+'
            if (/^\d+$/.test(v))
                return `+${v}`;
            return v;
        }
    },
    status: {
        type: String,
        // A person added to a queue must be able to receive its calls. With
        // 'On Break' every new agent row was born unavailable and nothing set
        // it to Available afterwards, so a fresh queue could never ring anyone.
        // default-api's copy of this schema says the same. Going on a break
        // stays an explicit act (presence writes 'On Break', sign-out writes
        // 'Logged Out'). Ported from the 5 Sep 2026 bundle patch.
        default: 'Available'
    },
    state: {
        type: String,
        // 'Waiting' is the state the queue rings; 'Idle' was never rung. Ported
        // with the status default above from the 5 Sep 2026 bundle patch.
        default: 'Waiting'
    },
    // Integer mappings
    /* The duty axis (agent workday). break_reason {id, name} while status is
       'On Break'; pending_duty holds a change asked for during a queue call,
       applied by the queue picker when the call ends. Mixed because the
       picker (pymongo) writes them too. */
    break_reason: {
        type: mongoose_1.Schema.Types.Mixed,
        default: null
    },
    pending_duty: {
        type: mongoose_1.Schema.Types.Mixed,
        default: null
    },
    max_no_answer: {
        type: Number,
        default: 3
    },
    wrap_up_time: {
        type: Number,
        default: 0
    },
    reject_delay_time: {
        type: Number,
        default: 0
    },
    busy_delay_time: {
        type: Number,
        default: 0
    },
    no_answer_delay_time: {
        type: Number,
        default: 0
    },
    // Timestamp integers (Unix epoch)
    last_bridge_start: {
        type: Number,
        default: 0
    },
    last_bridge_end: {
        type: Number,
        default: 0
    },
    last_offered_call: {
        type: Number,
        default: 0
    },
    last_status_change: {
        type: Number,
        default: 0
    },
    /* Epoch second at which the person's last web session dropped while on
       duty or on break; non-zero = disconnected, status kept, not rung. */
    disconnected_at: {
        type: Number,
        default: 0
    },
    /* Epoch second at which the person joined the campaign this queue
       belongs to (0 = not joined). Set by the join event, cleared by leave
       and by the disconnect sweep. The dialer engine counts an Available row
       as free only while this is set. Duty itself is never derived from it. */
    campaign_joined_at: {
        type: Number,
        default: 0
    },
    /* The browser tab that joined the campaign this queue belongs to: its
       SIP contact identity (`sip:<token>@<token>.invalid`, the user@host the
       switch stores for that tab's registration). Sent by the tab with the
       join, cleared with "" on leave and by the disconnect sweep. The queue
       picker passes it to the switch as ring_contact, and the queue script
       rings only that tab instead of every registered tab of the login.
       Strict schema: the field must be declared to be stored. */
    ring_contact: {
        type: String,
        default: ''
    },
    // Counters
    no_answer_count: {
        type: Number,
        default: 0
    },
    calls_answered: {
        type: Number,
        default: 0
    },
    talk_time: {
        type: Number,
        default: 0
    },
    ready_time: {
        type: Number,
        default: 0
    },
    external_calls_count: {
        type: Number,
        default: 0
    }
}, {
    // Automatically handles created_at and updated_at
    timestamps: {
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    }
});
// Indexes for performance (common in call center queries)
exports.QueueAgentSchema.index({
    status: 1,
    state: 1
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/QueueAgentModel.ts?
}