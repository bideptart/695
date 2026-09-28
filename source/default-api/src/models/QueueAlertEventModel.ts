/* One row per queue alert decision worth keeping: a breach that was sent,
 * and the reading that ended it. The screen lists these as "recent alerts";
 * the cron reads the newest row per rule to know whether a breach is still
 * the same breach (cooldown) or a new one.
 *
 * Main Mongo, not the tenant MySQL: default-api already owns Mongo models and
 * a new tenant table would need a migration that, today, only reaches new
 * tenants. Scoped by company_uuid on every read.
 */
import mongoose, { Document, Schema } from "mongoose";

export interface IQueueAlertEvent extends Document {
    company_uuid: string;
    rule_id: string;
    rule_name: string;
    metric: string;
    operator: string;
    threshold: number;
    window_minutes: number;
    queue_uuids: string[];
    queue_names: string[];
    status: "breached" | "recovered";
    value: number | null;
    value_text: string;
    offered: number;
    window_from: Date | null;
    window_to: Date | null;
    evaluated_at: Date;
    recipients: string[];
    channel: { email: boolean; sms: boolean };
    email_sent: number;
    sms_sent: number;
    delivery_error: string | null;
    message: string;
    created_at: Date;
    updated_at: Date;
}

const QueueAlertEventSchema = new Schema<IQueueAlertEvent>(
    {
        company_uuid: { type: String, required: true, index: true },
        rule_id: { type: String, required: true },
        rule_name: { type: String, default: "" },
        metric: { type: String, required: true },
        operator: { type: String, default: "<" },
        threshold: { type: Number, default: 0 },
        window_minutes: { type: Number, default: 15 },
        queue_uuids: { type: [String], default: [] },
        queue_names: { type: [String], default: [] },
        status: { type: String, enum: ["breached", "recovered"], required: true },
        value: { type: Number, default: null },
        value_text: { type: String, default: "" },
        offered: { type: Number, default: 0 },
        window_from: { type: Date, default: null },
        window_to: { type: Date, default: null },
        evaluated_at: { type: Date, required: true },
        recipients: { type: [String], default: [] },
        channel: { type: Object, default: { email: true, sms: false } },
        email_sent: { type: Number, default: 0 },
        sms_sent: { type: Number, default: 0 },
        delivery_error: { type: String, default: null },
        message: { type: String, default: "" },
    },
    {
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

QueueAlertEventSchema.index({ company_uuid: 1, rule_id: 1, evaluated_at: -1 });
QueueAlertEventSchema.index({ company_uuid: 1, evaluated_at: -1 });

const QueueAlertEventModel = mongoose.model<IQueueAlertEvent>("queue_alert_events", QueueAlertEventSchema);
export default QueueAlertEventModel;
