import Joi from "joi";

const alertContext = Joi.object()
    .options({ abortEarly: false })
    .keys({
        scopeType: Joi.string()
            .valid("user", "company", "ip", "device", "card", "phone", "system")
            .allow("", null),
        scopeValue: Joi.string().empty().required().messages({
            "string.base": "scopeValue is required",
            "string.empty": "scopeValue is required",
            "any.required": "scopeValue is required",
        }),
        scopeCountry: Joi.string().allow("", null),
        userUuid: Joi.string().allow("", null),
        companyUuid: Joi.string().allow("", null),
        title: Joi.string().allow("", null),
        summary: Joi.string().allow("", null),
        payload: Joi.object().unknown(true).allow(null),
    });

export const ingestAlertEvent = Joi.object()
    .options({ abortEarly: false })
    .keys({
        rule_key: Joi.string().empty().required().messages({
            "string.base": "rule_key is required",
            "string.empty": "rule_key is required",
            "any.required": "rule_key is required",
        }),
        mode: Joi.string().valid("signal", "metric").default("signal"),
        service: Joi.string().allow("", null),
        notify_user: Joi.boolean().optional(),
        context: alertContext.required(),
        measurements: Joi.when("mode", {
            is: "metric",
            then: Joi.array()
                .items(
                    Joi.object({
                        label: Joi.string().empty().required().messages({
                            "string.base": "measurement label is required",
                            "string.empty": "measurement label is required",
                            "any.required": "measurement label is required",
                        }),
                        value: Joi.number().required().messages({
                            "number.base": "measurement value must be a number",
                            "any.required": "measurement value is required",
                        }),
                    }),
                )
                .min(1)
                .required(),
            otherwise: Joi.forbidden(),
        }),
        notification: Joi.object()
            .keys({
                actionPath: Joi.string().allow("", null),
                description: Joi.string().allow("", null),
                isSendEmail: Joi.boolean().optional(),
            })
            .optional(),
    });

export const operatorSecurityAlertNotification = Joi.object()
    .options({ abortEarly: false })
    .keys({
        company_uuid: Joi.string().trim().allow("", null).optional(),
        user_uuid: Joi.string().trim().allow("", null).optional(),
        action_url: Joi.string().trim().required(),
        notification_settings: Joi.object({
            security_alert: Joi.object({
                email: Joi.boolean().required(),
                socket: Joi.boolean().required(),
                sms: Joi.boolean().required(),
                push: Joi.boolean().required(),
            }).required(),
        }).required(),
        sms_provider: Joi.string().valid("DIDWW", "TELNYX").optional(),
        sms_body: Joi.string().trim().allow("", null).optional(),
        recipient: Joi.object({
            name: Joi.string().trim().required(),
            email: Joi.string().email().trim().allow("", null).optional(),
            phone: Joi.string().trim().allow("", null).optional(),
        }).required(),
        alert: Joi.object({
            uuid: Joi.string().trim().allow("", null).optional(),
            title: Joi.string().trim().required(),
            summary: Joi.string().trim().required(),
            severity: Joi.string().valid("SEV-1", "SEV-3").required(),
        }).required(),
    });

export const alertRecipientsUpdate = Joi.object({
    recipients: Joi.array()
        .items(
            Joi.object({
                uuid: Joi.string().allow("", null).optional(),
                name: Joi.string().trim().required().messages({
                    "string.base": "Recipient name is required",
                    "string.empty": "Recipient name is required",
                    "any.required": "Recipient name is required",
                }),
                email: Joi.string().email().allow("", null).optional().messages({
                    "string.email": "Recipient email must be valid",
                }),
                phone: Joi.string().trim().allow("", null).optional(),
            }).custom((value, helpers) => {
                const hasEmail = Boolean(String(value?.email || "").trim());
                const hasPhone = Boolean(String(value?.phone || "").trim());

                if (!hasEmail && !hasPhone) {
                    return helpers.error("any.invalid");
                }

                return value;
            }, "recipient contact validation"),
        )
        .required(),
}).messages({
    "any.invalid": "Each recipient must include at least an email or phone",
});

export const alertRulesUpdate = Joi.object({
    rules: Joi.array()
        .items(
            Joi.object({
                key: Joi.string().required().messages({
                    "string.base": "Rule key is required",
                    "any.required": "Rule key is required",
                }),
                alert_threshold_value: Joi.number().positive().required(),
                alert_interval_minutes: Joi.number().positive().required(),
                default_alert_threshold_value: Joi.number()
                    .positive()
                    .required(),
                default_alert_interval_minutes: Joi.number()
                    .positive()
                    .required(),
                action_threshold_value: Joi.number().positive().allow(null),
                action_interval_minutes: Joi.number().positive().allow(null),
                block_duration_minutes: Joi.number().positive().allow(null),
                default_action_threshold_value: Joi.number()
                    .positive()
                    .allow(null),
                default_action_interval_minutes: Joi.number()
                    .positive()
                    .allow(null),
                default_block_duration_minutes: Joi.number()
                    .positive()
                    .allow(null),
            }),
        )
        .min(1)
        .required(),
});
