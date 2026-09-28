/* What a queue alert rule may look like when it arrives from the screen.
 *
 * Sits beside AlertValidator (the security alerts) as its own file so the
 * security vocabulary is untouched. The metric list is the catalogue in
 * services/alerts/queueAlertRules.ts, so a metric the cron cannot name
 * cannot be saved. The two live-queue metrics (calls waiting, longest wait)
 * are accepted and stored - the screen marks them as not measured yet.
 */
import Joi from "joi";
import {
    QUEUE_ALERT_MAX_RECIPIENTS,
    QUEUE_ALERT_MAX_RULES,
    QUEUE_ALERT_METRIC_KEYS,
    QUEUE_ALERT_OPERATORS,
    QUEUE_ALERT_WINDOWS,
} from "@/services/alerts/queueAlertRules";

const queueAlertRule = Joi.object({
    id: Joi.string().trim().max(40).allow("", null).optional(),
    name: Joi.string().trim().max(80).allow("", null).optional(),
    metric: Joi.string()
        .valid(...QUEUE_ALERT_METRIC_KEYS)
        .required()
        .messages({
            "any.only": "Pick a metric from the list",
            "any.required": "Pick a metric from the list",
        }),
    operator: Joi.string()
        .valid(...QUEUE_ALERT_OPERATORS)
        .required()
        .messages({ "any.only": "The comparison must be one of <, <=, >, >=" }),
    threshold: Joi.number().min(0).max(100000).required().messages({
        "number.base": "The threshold must be a number",
        "number.min": "The threshold cannot be negative",
        "any.required": "A threshold is required",
    }),
    window_minutes: Joi.number()
        .valid(...QUEUE_ALERT_WINDOWS)
        .required()
        .messages({ "any.only": "The window must be 5, 15 or 60 minutes" }),
    queue_uuids: Joi.array().items(Joi.string().trim().max(64)).max(200).default([]),
    min_calls: Joi.number().integer().min(1).max(1000).default(1),
    recipients: Joi.object({
        mode: Joi.string().valid("admins", "custom").default("admins"),
        emails: Joi.array()
            .items(Joi.string().trim().email({ tlds: { allow: false } }).max(120))
            .max(QUEUE_ALERT_MAX_RECIPIENTS)
            .default([])
            .messages({ "string.email": "One of the email addresses is not valid" }),
        phones: Joi.array()
            .items(Joi.string().trim().pattern(/^\+?[0-9]{7,16}$/).max(20))
            .max(QUEUE_ALERT_MAX_RECIPIENTS)
            .default([])
            .messages({ "string.pattern.base": "Phone numbers must be digits, with an optional leading +" }),
    })
        .default({ mode: "admins", emails: [], phones: [] })
        .custom((value, helpers) => {
            if (value?.mode === "custom" && !(value?.emails || []).length && !(value?.phones || []).length) {
                return helpers.error("any.invalid");
            }
            return value;
        }, "custom recipients need at least one address")
        .messages({ "any.invalid": "Custom recipients need at least one email address or phone number" }),
    channel: Joi.object({
        email: Joi.boolean().default(true),
        sms: Joi.boolean().default(false),
    })
        .default({ email: true, sms: false })
        .custom((value, helpers) => {
            if (!value?.email && !value?.sms) return helpers.error("any.invalid");
            return value;
        }, "at least one channel")
        .messages({ "any.invalid": "Turn on email or text, or both" }),
    enabled: Joi.boolean().default(true),
});

export const queueAlertRulesUpdate = Joi.object({
    rules: Joi.array().items(queueAlertRule).max(QUEUE_ALERT_MAX_RULES).required().messages({
        "array.base": "rules must be a list",
        "array.max": `At most ${QUEUE_ALERT_MAX_RULES} rules`,
        "any.required": "rules is required",
    }),
    version: Joi.number().integer().min(1).optional(),
}).options({ abortEarly: false, stripUnknown: true });

export const queueAlertHistoryQuery = Joi.object({
    limit: Joi.number().integer().min(1).max(200).default(50),
    rule_id: Joi.string().trim().max(40).allow("", null).optional(),
}).options({ stripUnknown: true });
