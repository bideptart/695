import mongoose, { Schema } from "mongoose";
import { ILiveCall } from "./request/ILiveCall";

const LiveCallSchema = new Schema<ILiveCall>(
  {
    call_uuid: { type: String, required: true },
    agent_extension: { type: String, default: null },
    agent_name: { type: String, default: null },
    answered_at: { type: Date, default: null },
    call_dialed: { type: Boolean, default: false },
    call_type: { type: String, required: true },
    called_number: { type: String, default: null },
    caller_number: { type: String, required: true },
    context_path: { type: [String], default: [] },
    current_context: { type: String, default: null },
    direction: { type: String, default: null },
    started_at: { type: Date, default: null },
    status: { type: String, required: true },
    updated_at: { type: Date, default: null },
    agent_status: { type: String, default: null },
    b_leg_uuid: { type: String, default: null },
    company_uuid: { type: String, required: true },
    contact_name: { type: String, default: null },
    contact_uuid: { type: String, default: null },
    did_number: { type: String, default: null },
    domain: { type: String, default: null },
    forward_type: { type: String, default: null },
    forward_value: { type: String, default: null },
    ringing_at: { type: Date, default: null },
    bridged_at: { type: Date, default: null },
    ended_at: { type: Date, default: null },
    hangup_cause: { type: String, default: null },
    cause: { type: String, default: null },
    talk_time_sec: { type: Number, default: 0 },
    wait_time_sec: { type: Number, default: 0 },
    created_at: { type: Date, default: Date.now },
  },
  {
    timestamps: { createdAt: "created_at" },
    collection: "live_calls",
  },
);

LiveCallSchema.index({ call_type: 1, forward_type: 1, forward_value: 1, domain: 1 });

LiveCallSchema.virtual("queue", {
  ref: "queues",
  localField: "forward_value",
  foreignField: "uuid",
  justOne: true,
  options: { match: { type: "QUEUE" } },
});

const LiveCallModel = mongoose.model<ILiveCall>("LiveCall", LiveCallSchema);

export default LiveCallModel;
