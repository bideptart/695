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
    user: Joi.object().unknown(true).allow(null),
    company: Joi.object().unknown(true).allow(null),
  });

const measurementsSchema = Joi.array()
  .items(
    Joi.object({
      label: Joi.string().required(),
      value: Joi.number().required(),
    }),
  )
  .min(1);

export const ingestAlertEvent = Joi.object()
  .options({ abortEarly: false })
  .keys({
    rule_key: Joi.string().empty().required(),
    mode: Joi.string().valid("signal", "metric").default("signal"),
    service: Joi.string().allow("", null),
    notify_user: Joi.boolean().optional(),
    context: alertContext.required(),
    measurements: Joi.when("mode", {
      is: "metric",
      then: measurementsSchema.required(),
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

export const actionCheckSchema = Joi.object()
  .options({ abortEarly: false })
  .keys({
    rule_key: Joi.string().empty().required(),
    context: alertContext.required(),
  });

export const actionEvaluateSchema = Joi.object()
  .options({ abortEarly: false })
  .keys({
    rule_key: Joi.string().empty().required(),
    mode: Joi.string().valid("signal", "metric").default("signal"),
    service: Joi.string().allow("", null),
    context: alertContext.required(),
    measurements: Joi.when("mode", {
      is: "metric",
      then: measurementsSchema.required(),
      otherwise: Joi.forbidden(),
    }),
  });

const guardValidationSchema = Joi.object()
  .options({ abortEarly: false })
  .keys({
    type: Joi.string().valid("positive_number").required(),
    field: Joi.string().empty().required(),
    value: Joi.any().allow(null, ""),
    max_decimal_places: Joi.number().integer().min(0).optional(),
    invalid_message: Joi.string().allow("", null).optional(),
  });

export const guardEvaluateSchema = Joi.object()
  .options({ abortEarly: false })
  .keys({
    rule_key: Joi.string().empty().required(),
    mode: Joi.string().valid("signal", "metric").default("signal"),
    service: Joi.string().allow("", null),
    message: Joi.string().allow("", null),
    block_message: Joi.string().allow("", null),
    context: alertContext.required(),
    validation: guardValidationSchema.optional(),
    measurements: Joi.when("mode", {
      is: "metric",
      then: measurementsSchema.required(),
      otherwise: Joi.forbidden(),
    }),
  });

export const alertList = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(500).optional(),
    severity: Joi.string()
      .valid("SEV-3", "SEV-1")
      .allow("", null),
    alert_group: Joi.string().allow("", null),
    status: Joi.string()
      .valid("all", "active", "open", "acknowledged", "resolved", "suppressed")
      .allow("", null),
    company_uuid: Joi.string().allow("", null),
    user_uuid: Joi.string().allow("", null),
    search: Joi.string().allow("", null),
    date_from: Joi.date().allow("", null),
    date_to: Joi.date().allow("", null),
  });

export const alertRulesUpdate = Joi.object()
  .options({ abortEarly: false })
  .keys({
    rules: Joi.array()
      .items(
        Joi.object({
          key: Joi.string().required(),
          alert_threshold_value: Joi.number().positive().required(),
          alert_interval_minutes: Joi.number().integer().positive().required(),
          default_alert_threshold_value: Joi.number().positive().required(),
          default_alert_interval_minutes: Joi.number().integer().positive().required(),
          action_threshold_value: Joi.number().positive().allow(null),
          action_interval_minutes: Joi.number().integer().positive().allow(null),
          block_duration_minutes: Joi.number().integer().positive().allow(null),
          default_action_threshold_value: Joi.number().positive().allow(null),
          default_action_interval_minutes: Joi.number().integer().positive().allow(null),
          default_block_duration_minutes: Joi.number().integer().positive().allow(null),
        }),
      )
      .min(1)
      .required(),
    actor_uuid: Joi.string().allow("", null).optional(),
  });

export const alertRecipientsUpdate = Joi.object()
  .options({ abortEarly: false })
  .keys({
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
    actor_uuid: Joi.string().allow("", null).optional(),
  })
  .messages({
    "any.invalid": "Each recipient must include at least an email or phone",
  });

export const alertActor = Joi.object()
  .options({ abortEarly: false })
  .keys({
    actor_uuid: Joi.string().allow("", null).optional(),
  });
