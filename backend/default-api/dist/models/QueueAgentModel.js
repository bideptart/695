"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = require("mongoose");
const QueueAgentSchema = new mongoose_1.Schema({
    instance_id: { type: String, default: 'single_box', required: true },
    queue_uuid: { type: mongoose_1.Schema.Types.ObjectId, index: true, default: null },
    name: { type: String, trim: true },
    user_detail: { type: mongoose_1.Schema.Types.Mixed, default: {} },
    type: { type: String, default: 'callback' },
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
    /* A person added to a queue is ready to take its calls.
     *
     * This defaulted to 'On Break', which meant every agent row created for a
     * new queue was born unavailable. The queue is not allowed to ring anybody
     * On Break, so a freshly created queue could never connect a call - and
     * nothing set it to Available afterwards, so it stayed that way. Adding
     * somebody to a queue and having them silently not receive its calls is
     * not a defensible default.
     *
     * Going on a break stays an explicit act: presence still writes 'On Break'
     * when somebody goes away, and 'Logged Out' on sign-out. */
    status: { type: String, default: 'Available' },
    state: { type: String, default: 'Waiting' },
    // Integer mappings
    max_no_answer: { type: Number, default: 3 },
    wrap_up_time: { type: Number, default: 0 },
    reject_delay_time: { type: Number, default: 0 },
    busy_delay_time: { type: Number, default: 0 },
    no_answer_delay_time: { type: Number, default: 0 },
    // Timestamp integers (Unix epoch)
    last_bridge_start: { type: Number, default: 0 },
    last_bridge_end: { type: Number, default: 0 },
    last_offered_call: { type: Number, default: 0 },
    last_status_change: { type: Number, default: 0 },
    // Counters
    no_answer_count: { type: Number, default: 0 },
    calls_answered: { type: Number, default: 0 },
    talk_time: { type: Number, default: 0 },
    ready_time: { type: Number, default: 0 },
    external_calls_count: { type: Number, default: 0 }
}, {
    // Automatically handles created_at and updated_at
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
});
// Indexes for performance (common in call center queries)
QueueAgentSchema.index({ status: 1, state: 1 });
const QueueAgentModel = (0, mongoose_1.model)('Agent', QueueAgentSchema);
exports.default = QueueAgentModel;
