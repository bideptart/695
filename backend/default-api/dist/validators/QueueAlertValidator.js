"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.queueAlertHistoryQuery = exports.queueAlertRulesUpdate = void 0;
/* What a queue alert rule may look like when it arrives from the screen.
 *
 * Sits beside AlertValidator (the security alerts) as its own file so the
 * security vocabulary is untouched. The metric list is the catalogue in
 * services/alerts/queueAlertRules.ts, so a metric the cron cannot name
 * cannot be saved. The two live-queue metrics (calls waiting, longest wait)
 * are accepted and stored - the screen marks them as not measured yet.
 */
const joi_1 = __importDefault(require("joi"));
const queueAlertRules_1 = require("../services/alerts/queueAlertRules");
const queueAlertRule = joi_1.default.object({
    id: joi_1.default.string().trim().max(40).allow("", null).optional(),
    name: joi_1.default.string().trim().max(80).allow("", null).optional(),
    metric: joi_1.default.string()
        .valid(...queueAlertRules_1.QUEUE_ALERT_METRIC_KEYS)
        .required()
        .messages({
        "any.only": "Pick a metric from the list",
        "any.required": "Pick a metric from the list",
    }),
    operator: joi_1.default.string()
        .valid(...queueAlertRules_1.QUEUE_ALERT_OPERATORS)
        .required()
        .messages({ "any.only": "The comparison must be one of <, <=, >, >=" }),
    threshold: joi_1.default.number().min(0).max(100000).required().messages({
        "number.base": "The threshold must be a number",
        "number.min": "The threshold cannot be negative",
        "any.required": "A threshold is required",
    }),
    window_minutes: joi_1.default.number()
        .valid(...queueAlertRules_1.QUEUE_ALERT_WINDOWS)
        .required()
        .messages({ "any.only": "The window must be 5, 15 or 60 minutes" }),
    queue_uuids: joi_1.default.array().items(joi_1.default.string().trim().max(64)).max(200).default([]),
    min_calls: joi_1.default.number().integer().min(1).max(1000).default(1),
    recipients: joi_1.default.object({
        mode: joi_1.default.string().valid("admins", "custom").default("admins"),
        emails: joi_1.default.array()
            .items(joi_1.default.string().trim().email({ tlds: { allow: false } }).max(120))
            .max(queueAlertRules_1.QUEUE_ALERT_MAX_RECIPIENTS)
            .default([])
            .messages({ "string.email": "One of the email addresses is not valid" }),
        phones: joi_1.default.array()
            .items(joi_1.default.string().trim().pattern(/^\+?[0-9]{7,16}$/).max(20))
            .max(queueAlertRules_1.QUEUE_ALERT_MAX_RECIPIENTS)
            .default([])
            .messages({ "string.pattern.base": "Phone numbers must be digits, with an optional leading +" }),
    })
        .default({ mode: "admins", emails: [], phones: [] })
        .custom((value, helpers) => {
        if ((value === null || value === void 0 ? void 0 : value.mode) === "custom" && !((value === null || value === void 0 ? void 0 : value.emails) || []).length && !((value === null || value === void 0 ? void 0 : value.phones) || []).length) {
            return helpers.error("any.invalid");
        }
        return value;
    }, "custom recipients need at least one address")
        .messages({ "any.invalid": "Custom recipients need at least one email address or phone number" }),
    channel: joi_1.default.object({
        email: joi_1.default.boolean().default(true),
        sms: joi_1.default.boolean().default(false),
    })
        .default({ email: true, sms: false })
        .custom((value, helpers) => {
        if (!(value === null || value === void 0 ? void 0 : value.email) && !(value === null || value === void 0 ? void 0 : value.sms))
            return helpers.error("any.invalid");
        return value;
    }, "at least one channel")
        .messages({ "any.invalid": "Turn on email or text, or both" }),
    enabled: joi_1.default.boolean().default(true),
});
exports.queueAlertRulesUpdate = joi_1.default.object({
    rules: joi_1.default.array().items(queueAlertRule).max(queueAlertRules_1.QUEUE_ALERT_MAX_RULES).required().messages({
        "array.base": "rules must be a list",
        "array.max": `At most ${queueAlertRules_1.QUEUE_ALERT_MAX_RULES} rules`,
        "any.required": "rules is required",
    }),
    version: joi_1.default.number().integer().min(1).optional(),
}).options({ abortEarly: false, stripUnknown: true });
exports.queueAlertHistoryQuery = joi_1.default.object({
    limit: joi_1.default.number().integer().min(1).max(200).default(50),
    rule_id: joi_1.default.string().trim().max(40).allow("", null).optional(),
}).options({ stripUnknown: true });
