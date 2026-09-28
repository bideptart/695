import { model, Schema } from "mongoose";
import { v4 as uuidv4 } from "uuid";

const alertRuleOverrideSchema = new Schema(
  {
    uuid: {
      type: String,
      default: uuidv4,
      required: true,
      unique: true,
      index: true,
    },
    rule_key: { type: String, required: true, unique: true, index: true },
    alert_threshold_value: { type: Number, required: true },
    alert_interval_minutes: { type: Number, required: true },
    action_threshold_value: { type: Number, default: null },
    action_interval_minutes: { type: Number, default: null },
    block_duration_minutes: { type: Number, default: null },
    updated_by: { type: String, default: null },
  },
  {
    collection: "alert_rule_overrides",
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    versionKey: false,
  },
);

alertRuleOverrideSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret._id;
    return ret;
  },
});

const AlertRuleOverride = model("AlertRuleOverride", alertRuleOverrideSchema);

export default AlertRuleOverride;
