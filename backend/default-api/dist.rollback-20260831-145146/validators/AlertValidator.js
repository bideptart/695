"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.alertRulesUpdate = exports.alertRecipientsUpdate = exports.operatorSecurityAlertNotification = exports.ingestAlertEvent = void 0;
const joi_1 = __importDefault(require("joi"));
const alertContext = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    scopeType: joi_1.default.string()
        .valid("user", "company", "ip", "device", "card", "phone", "system")
        .allow("", null),
    scopeValue: joi_1.default.string().empty().required().messages({
        "string.base": "scopeValue is required",
        "string.empty": "scopeValue is required",
        "any.required": "scopeValue is required",
    }),
    scopeCountry: joi_1.default.string().allow("", null),
    userUuid: joi_1.default.string().allow("", null),
    companyUuid: joi_1.default.string().allow("", null),
    title: joi_1.default.string().allow("", null),
    summary: joi_1.default.string().allow("", null),
    payload: joi_1.default.object().unknown(true).allow(null),
});
exports.ingestAlertEvent = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    rule_key: joi_1.default.string().empty().required().messages({
        "string.base": "rule_key is required",
        "string.empty": "rule_key is required",
        "any.required": "rule_key is required",
    }),
    mode: joi_1.default.string().valid("signal", "metric").default("signal"),
    service: joi_1.default.string().allow("", null),
    notify_user: joi_1.default.boolean().optional(),
    context: alertContext.required(),
    measurements: joi_1.default.when("mode", {
        is: "metric",
        then: joi_1.default.array()
            .items(joi_1.default.object({
            label: joi_1.default.string().empty().required().messages({
                "string.base": "measurement label is required",
                "string.empty": "measurement label is required",
                "any.required": "measurement label is required",
            }),
            value: joi_1.default.number().required().messages({
                "number.base": "measurement value must be a number",
                "any.required": "measurement value is required",
            }),
        }))
            .min(1)
            .required(),
        otherwise: joi_1.default.forbidden(),
    }),
    notification: joi_1.default.object()
        .keys({
        actionPath: joi_1.default.string().allow("", null),
        description: joi_1.default.string().allow("", null),
        isSendEmail: joi_1.default.boolean().optional(),
    })
        .optional(),
});
exports.operatorSecurityAlertNotification = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    company_uuid: joi_1.default.string().trim().allow("", null).optional(),
    user_uuid: joi_1.default.string().trim().allow("", null).optional(),
    action_url: joi_1.default.string().trim().required(),
    notification_settings: joi_1.default.object({
        security_alert: joi_1.default.object({
            email: joi_1.default.boolean().required(),
            socket: joi_1.default.boolean().required(),
            sms: joi_1.default.boolean().required(),
            push: joi_1.default.boolean().required(),
        }).required(),
    }).required(),
    sms_provider: joi_1.default.string().valid("DIDWW", "TELNYX").optional(),
    sms_body: joi_1.default.string().trim().allow("", null).optional(),
    recipient: joi_1.default.object({
        name: joi_1.default.string().trim().required(),
        email: joi_1.default.string().email().trim().allow("", null).optional(),
        phone: joi_1.default.string().trim().allow("", null).optional(),
    }).required(),
    alert: joi_1.default.object({
        uuid: joi_1.default.string().trim().allow("", null).optional(),
        title: joi_1.default.string().trim().required(),
        summary: joi_1.default.string().trim().required(),
        severity: joi_1.default.string().valid("SEV-1", "SEV-3").required(),
    }).required(),
});
exports.alertRecipientsUpdate = joi_1.default.object({
    recipients: joi_1.default.array()
        .items(joi_1.default.object({
        uuid: joi_1.default.string().allow("", null).optional(),
        name: joi_1.default.string().trim().required().messages({
            "string.base": "Recipient name is required",
            "string.empty": "Recipient name is required",
            "any.required": "Recipient name is required",
        }),
        email: joi_1.default.string().email().allow("", null).optional().messages({
            "string.email": "Recipient email must be valid",
        }),
        phone: joi_1.default.string().trim().allow("", null).optional(),
    }).custom((value, helpers) => {
        const hasEmail = Boolean(String((value === null || value === void 0 ? void 0 : value.email) || "").trim());
        const hasPhone = Boolean(String((value === null || value === void 0 ? void 0 : value.phone) || "").trim());
        if (!hasEmail && !hasPhone) {
            return helpers.error("any.invalid");
        }
        return value;
    }, "recipient contact validation"))
        .required(),
}).messages({
    "any.invalid": "Each recipient must include at least an email or phone",
});
exports.alertRulesUpdate = joi_1.default.object({
    rules: joi_1.default.array()
        .items(joi_1.default.object({
        key: joi_1.default.string().required().messages({
            "string.base": "Rule key is required",
            "any.required": "Rule key is required",
        }),
        alert_threshold_value: joi_1.default.number().positive().required(),
        alert_interval_minutes: joi_1.default.number().positive().required(),
        default_alert_threshold_value: joi_1.default.number()
            .positive()
            .required(),
        default_alert_interval_minutes: joi_1.default.number()
            .positive()
            .required(),
        action_threshold_value: joi_1.default.number().positive().allow(null),
        action_interval_minutes: joi_1.default.number().positive().allow(null),
        block_duration_minutes: joi_1.default.number().positive().allow(null),
        default_action_threshold_value: joi_1.default.number()
            .positive()
            .allow(null),
        default_action_interval_minutes: joi_1.default.number()
            .positive()
            .allow(null),
        default_block_duration_minutes: joi_1.default.number()
            .positive()
            .allow(null),
    }))
        .min(1)
        .required(),
});
