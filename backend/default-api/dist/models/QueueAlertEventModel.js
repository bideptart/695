"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
/* One row per queue alert decision worth keeping: a breach that was sent,
 * and the reading that ended it. The screen lists these as "recent alerts";
 * the cron reads the newest row per rule to know whether a breach is still
 * the same breach (cooldown) or a new one.
 *
 * Main Mongo, not the tenant MySQL: default-api already owns Mongo models and
 * a new tenant table would need a migration that, today, only reaches new
 * tenants. Scoped by company_uuid on every read.
 */
const mongoose_1 = __importStar(require("mongoose"));
const QueueAlertEventSchema = new mongoose_1.Schema({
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
}, {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});
QueueAlertEventSchema.index({ company_uuid: 1, rule_id: 1, evaluated_at: -1 });
QueueAlertEventSchema.index({ company_uuid: 1, evaluated_at: -1 });
const QueueAlertEventModel = mongoose_1.default.model("queue_alert_events", QueueAlertEventSchema);
exports.default = QueueAlertEventModel;
