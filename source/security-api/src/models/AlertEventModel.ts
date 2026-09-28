import { model, Schema } from "mongoose";
import { v4 as uuidv4 } from "uuid";

const alertEventSchema = new Schema(
  {
    uuid: {
      type: String,
      default: uuidv4,
      required: true,
      unique: true,
      index: true,
    },
    alert_key: { type: String, required: true, index: true },
    alert_group: { type: String, required: true, index: true },
    severity: {
      type: String,
      enum: ["SEV-3", "SEV-1", null],
      default: null,
      index: true,
    },
    scope_type: { type: String, required: true, index: true },
    scope_value: { type: String, required: true, index: true },
    scope_country: { type: String, default: null, index: true },
    user_uuid: { type: String, default: null, index: true },
    company_uuid: { type: String, default: null, index: true },
    user: {
      uuid: { type: String, default: null },
      name: { type: String, default: null },
      email: { type: String, default: null },
      phone: { type: String, default: null },
    },
    company: {
      uuid: { type: String, default: null },
      name: { type: String, default: null },
      db_name: { type: String, default: null },
    },
    status: {
      type: String,
      enum: ["open", "acknowledged", "resolved", "suppressed"],
      default: "suppressed",
      index: true,
    },
    title: { type: String, required: true },
    summary: { type: String, required: true },
    metric_value: { type: Number, default: null },
    metric_unit: { type: String, default: null },
    threshold_value: { type: Number, default: null },
    window_label: { type: String, default: null },
    dedupe_key: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    first_seen_at: { type: Date, default: null },
    last_seen_at: { type: Date, default: null, index: true },
    acknowledged_at: { type: Date, default: null },
    resolved_at: { type: Date, default: null },
    acknowledged_by: { type: String, default: null },
    resolved_by: { type: String, default: null },
  },
  {
    collection: "alert_events",
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    versionKey: false,
  },
);

alertEventSchema.index({ dedupe_key: 1, last_seen_at: -1 });

alertEventSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret._id;
    return ret;
  },
});

const AlertEvent = model("AlertEvent", alertEventSchema);

export default AlertEvent;
