import Joi from "joi";
const weekdayValidation = Joi.string().valid("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT");

export const saveEventTaskValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    eventTaskId: Joi.string().optional().allow(null, "").messages({
      "string.base": "eventTaskId must be a string",
    }),

    name: Joi.string().empty().required().messages({
      "string.base": "name ID is required",
      "string.empty": "name ID is required",
      "any.required": "name ID is required.",
    }),

    timeRange: Joi.number().when("category", {
      is: "EVENT",
      then: Joi.number().required().messages({
        "number.base": "timeRange must be a number",
        "any.required": "timeRange is required when category is EVENT",
      }),
      otherwise: Joi.number().optional().allow(null).messages({
        "number.base": "timeRange must be a number",
      }),
    }),

    startTime: Joi.date().iso().required().messages({
      "string.base": "startTime must be a valid string (Date)",
      "any.required": "startTime is required",
    }),

    endTime: Joi.string().when("category", {
      is: "EVENT",
      then: Joi.string().required().messages({
        string: "endTime must be a string (date)",
        "any.required": "endTime is required when category is EVENT",
      }),
      otherwise: Joi.string().optional().allow(null).messages({
        "string.base": "endTime must be a string (date)",
      }),
    }),

    description: Joi.string().allow(null, "").messages({
      "string.base": "Description must be a string",
    }),

    category: Joi.string().valid("EVENT", "TASK").required().messages({
      "any.only": "Category must be either EVENT or TASK",
      "any.required": "Category is required",
    }),

    referenceId: Joi.string().when("category", {
      is: "EVENT",
      then: Joi.string().required().messages({
        "string.base": "referenceId must be a string",
        "string.empty": "referenceId is required when category is EVENT",
        "any.required": "referenceId is required when category is EVENT",
      }),
      otherwise: Joi.string().optional().allow(null, "").messages({
        "string.base": "referenceId must be a string",
      }),
    }),

    mode: Joi.string().valid("CHAT", "CALL", "CALENDAR", "VIDEO", "AI").required().messages({
      "string.base": "Mode must be a string",
      "any.only": "Mode must be CHAT, CALL, CALENDAR, VIDEO or AI",
      "any.required": "Mode is required",
    }),
    requestStatus: Joi.string().optional().allow(null).messages({
      "string.base": "requestStatus must be a string",
    }),
    callerId: Joi.string().allow(null, ""),
    number: Joi.string().allow(null, ""),
    didNumber: Joi.string().allow(null, ""),
    contactId: Joi.string().allow(null, ""),
    sipCallId: Joi.string().allow(null, ""),
    reminder: Joi.boolean().default(false),
    reminderStatus: Joi.string().valid("PENDING", "SENT").allow(null, ""),
    status: Joi.string().valid("PENDING", "COMPLETED", "IN_PROGRESS", "COMPLETE").optional().messages({
      "any.only": "Status must be either PENDING or COMPLETED",
    }),
    source: Joi.string()
      .valid("CONTACT", "LEAD", "DIALER", "DEPARTMENT", "QUEUE", "CALENDAR", "APPOINTMENT", "CALLBACK", "CLIENT")
      .allow(null, ""),
    reminderMode: Joi.array()
      .items(Joi.string().valid("EMAIL", "NOTIFICATION", "SMS").allow(null, ""))
      .required()
      .messages({
        "array.base": "reminderMode should be an array",
        "any.required": "reminderMode is required",
      }),
    details: Joi.object().min(0).unknown(true).allow(null, ""),
    client_uuid: Joi.string().trim().optional().allow(null, ""),
    schedule_type: Joi.string().valid("ONE_TIME", "RECURRING").default("ONE_TIME"),

    frequency: Joi.when("schedule_type", {
      is: "RECURRING",
      then: Joi.string().valid("DAILY", "WEEKLY", "MONTHLY", "CUSTOM").optional().allow(null, ""),
      otherwise: Joi.any().strip(),
    }),

    byweekday: Joi.when("frequency", {
      is: "CUSTOM",
      then: Joi.array().items(weekdayValidation).min(1).unique().required().messages({
        "array.min": "Please select at least one weekday for custom frequency.",
        "array.unique": "Duplicate weekdays are not allowed.",
        "any.required": "Weekdays are required for custom frequency.",
      }),
      otherwise: Joi.array().max(0).default([]),
    }),
    //filename: Joi.string().trim().optional().allow(null, ""),
    filename: Joi.string()
      .trim()
      .optional()
      .allow(null, "")
      .pattern(/\.(pdf|jpg|jpeg|png|gif)$/i)
      .messages({
        "string.pattern.base": "Only PDF and image files (pdf, jpg, jpeg, png, gif) are allowed.",
      }),
  });

export const eventTaskRemoveValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    eventTaskId: Joi.string().allow(null, "").messages({
      "string.base": "eventTaskId must be a string",
    }),
    referenceId: Joi.string().allow(null, "").messages({
      "string.base": "referenceId must be a string",
    }),
  })
  .or("eventTaskId", "referenceId")
  .messages({
    "object.missing": "Either eventTaskId or referenceId is required.",
  });

export const eventTaskUpdateStatusValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    eventTaskId: Joi.string().empty().required().messages({
      "string.base": "eventTaskId is required",
      "string.empty": "eventTaskId is required",
      "any.required": "eventTaskId is required.",
    }),
    status: Joi.string().valid("PENDING", "COMPLETED", "IN_PROGRESS", "COMPLETE").required().messages({
      "any.only": "Status must be either PENDING or COMPLETED",
      "any.required": "Status is required.",
    }),
    note: Joi.object({
      note: Joi.string().optional().allow(null, "").messages({
        "string.empty": "Note text cannot be empty",
      }),
    }),
  });

export const eventTaskAssignMembersValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    eventTaskId: Joi.string().empty().required().messages({
      "string.base": "eventTaskId is required",
      "string.empty": "eventTaskId is required",
      "any.required": "eventTaskId is required.",
    }),
    members: Joi.array()
      .items(
        Joi.object({
          user_uuid: Joi.string().required().messages({
            "string.base": "user_uuid must be a string",
            "any.required": "user_uuid is required.",
          }),
          email: Joi.string().allow(null, ""),
          name: Joi.string().allow(null, ""),
          type: Joi.string().allow(null, ""),
        }).unknown(true),
      )
      .required()
      .messages({
        "array.base": "members must be an array.",
        "any.required": "members is required.",
      }),
  });

export const eventTaskSummaryValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    category: Joi.string().valid("EVENT", "TASK").optional().messages({
      "any.only": "Category must be either EVENT or TASK",
    }),
    days: Joi.number().integer().min(1).max(90).optional().messages({
      "number.base": "days must be a number",
      "number.integer": "days must be an integer",
      "number.min": "days must be at least 1",
      "number.max": "days must be 90 or less",
    }),
    timezone: Joi.string().optional().allow(null, ""),
  });

export const clientTaskCountValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    timezone: Joi.string().optional().allow(null, ""),
    filter_date: Joi.object({
      from: Joi.string().required().messages({
        "string.base": "filter_date.from must be a string",
        "any.required": "filter_date.from is required",
      }),
      to: Joi.string().required().messages({
        "string.base": "filter_date.to must be a string",
        "any.required": "filter_date.to is required",
      }),
    })
      .required()
      .messages({
        "any.required": "filter_date is required",
      }),
    filters: Joi.array()
      .items(
        Joi.object({
          key: Joi.string().required().messages({
            "string.base": "filters.key must be a string",
            "any.required": "filters.key is required",
          }),
          value: Joi.alternatives()
            .try(Joi.array().items(Joi.string().trim().allow(null, "")), Joi.string().trim().allow(null, ""))
            .optional(),
        }).unknown(true),
      )
      .optional(),
  });

export const saveAccessToken = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    type: Joi.string().valid("google", "outlook").required().messages({
      "any.only": "Type must be either 'google' or 'outlook'.",
      "string.empty": "Type is required.",
      "any.required": "Type is required.",
    }),
    token: Joi.string().allow(null, ""),
    origin: Joi.string().allow(null, ""),
  });

export const calendarDisconnectValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
  });

export const calendarEventCreateValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
  });

export const calendarEventUpdateValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
  });

export const calendarEventDeleteValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
  });

export const calendarEventListValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    type: Joi.string().valid("google", "outlook").required().messages({
      "any.only": "Type must be either google or outlook",
      "any.required": "Type is required",
    }),
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
    calendarId: Joi.string().optional().allow(null, ""),
    googleCalendarId: Joi.string().optional().allow(null, ""),
    outlookCalendarId: Joi.string().optional().allow(null, ""),
    timeMin: Joi.string().optional().allow(null, ""),
    timeMax: Joi.string().optional().allow(null, ""),
    maxResults: Joi.number().optional().allow(null),
    pageToken: Joi.string().optional().allow(null, ""),
    singleEvents: Joi.boolean().optional().allow(null),
    orderBy: Joi.string().optional().allow(null, ""),
  });

export const calendarEventUpdateUserDataValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    domain: Joi.string().trim().empty().required().messages({
      "string.base": "domain must be a string",
      "string.empty": "domain is required",
      "any.required": "domain is required",
    }),
    userID: Joi.string().trim().empty().required().messages({
      "string.base": "userID must be a string",
      "string.empty": "userID is required",
      "any.required": "userID is required",
    }),
    name: Joi.string().trim().empty().required().messages({
      "string.base": "name must be a string",
      "string.empty": "name is required",
      "any.required": "name is required",
    }),
    email: Joi.string()
      .trim()
      .empty()
      .email({ tlds: { allow: false } })
      .required()
      .messages({
        "string.base": "email must be a string",
        "string.empty": "email is required",
        "string.email": "email must be a valid email",
        "any.required": "email is required",
      }),
    extension: Joi.string().trim().empty().required().messages({
      "string.base": "extension must be a string",
      "string.empty": "extension is required",
      "any.required": "extension is required",
    }),
  });

export const calendarConnectValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    type: Joi.string().valid("google", "outlook").required().messages({
      "any.only": "Type must be either google or outlook",
      "any.required": "Type is required",
    }),
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
  });

export const calenderAccessTokenValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    type: Joi.string().valid("google", "outlook").required().messages({
      "any.only": "Type must be either google or outlook",
      "any.required": "Type is required",
    }),

    googleCode: Joi.string().when("type", {
      is: "google",
      then: Joi.required().messages({
        "any.required": "googleCode is required when type is google",
      }),
      otherwise: Joi.forbidden(),
    }),

    outlookCode: Joi.string().when("type", {
      is: "outlook",
      then: Joi.required().messages({
        "any.required": "outlookCode is required when type is outlook",
      }),
      otherwise: Joi.forbidden(),
    }),
    origin: Joi.string().valid("local", "qa", "live", "localhost", "127.0.0.1", "ucaas").required().messages({
      "any.only": "Origin must be one of local, localhost, 127.0.0.1, qa, ucaas or live",
      "any.required": "Origin is required",
    }),
  });
