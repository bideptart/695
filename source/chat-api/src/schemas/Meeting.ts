import Joi from "joi";

const meetingBase = {
    name: Joi.string().allow(null, ""),
    type: Joi.string().empty().required().trim(true).valid("PRIVATE", "SCHEDULED", "INSTANT").messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Type must be one of 'PRIVATE', 'SCHEDULED' or 'INSTANT'",
    }),
    duration: Joi.number().allow(0).required().messages({
        "number.base": "Duration is required",
        "any.required": "Duration is required",
        "any.allowOnly": "Duration is required",
    }),
    startTime: Joi.string().pattern(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/).required().trim(true).messages({
        "string.base": "Start time is required",
        "string.pattern.base": "Start time must be in the format YYYY-MM-DD HH:mm:ss", // Enforces "Y-m-d H:i:s" format
        "any.required": "Start time is required",
    }),
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    password: Joi.string().allow(null, ""),
    hostName: Joi.string().allow(null, ""),
    allowHost: Joi.string().empty().required().trim(true).valid("Y", "N").messages({
        "string.base": "Allow host is required",
        "string.empty": "Allow host is required",
        "any.required": "Allow host is required",
        "any.only": "Allow host must be one of 'Y' or 'N'",
    }),
    members: Joi.alternatives().conditional("type", {
        is: "SCHEDULED",
        then: Joi.array().items(
            Joi.object({
                email: Joi.string().empty().required().trim(true).email().messages({
                    "string.base": "Email is required",
                    "string.empty": "Email is required",
                    "any.required": "Email is required",
                    "string.email": "Invalid email format",
                }),
                type: Joi.string().valid("MEMBER", "GUEST").default("MEMBER"),
                name: Joi.string().allow(null, ""),
                user_uuid: Joi.string().allow(null, ""),
            })
        ),
        otherwise: Joi.array().items(
            Joi.object({
                email: Joi.string().empty().required().trim(true).email().messages({
                    "string.base": "Email is required",
                    "string.empty": "Email is required",
                    "any.required": "Email is required",
                    "string.email": "Invalid email format",
                }),
                name: Joi.string().empty().required().trim(true).messages({
                    "string.base": "Name is required",
                    "string.empty": "Name is required",
                    "any.required": "Name is required",
                }),
                type: Joi.string().valid("MEMBER", "GUEST").default("MEMBER"),
            })
        ).default([]), // Defaults to an empty array if not "SCHEDULED"
    }),

    eventTaskId: Joi.string().allow(null, ""),
}

export const createMeeting = Joi.object().options({ abortEarly: false }).keys({
    ...meetingBase

    // googleEventId: Joi.string().allow(null, ""),
    // outlookEventId: Joi.string().allow(null, ""),
    // hubSpotEventId: Joi.string().allow(null, ""),
    // zohoEventId: Joi.string().allow(null, ""),

    // googleCalendarId: Joi.string().allow(null, ""),
    // outlookCalendarId: Joi.string().allow(null, ""),
    // description: Joi.string().allow(null, ""),
    // contactId: Joi.string().allow(null, ""),
    // category: Joi.string().valid("EVENT", "TASK"),
    // source: Joi.string().valid("CONTACT", "LEAD").allow(null, ""),
    // details: Joi.object().min(0).unknown(true).allow(null, ""),
    // // reminder required only if category is TASK
    // reminder: Joi.boolean().allow(null, "").default(false).when("category", {
    //     is: "TASK",
    //     then: Joi.required(),
    // }),
    // reminderMode: Joi.array().items(Joi.string().valid("EMAIL", "NOTIFICATION", "SMS")).when("category", {
    //     is: "TASK",
    //     then: Joi.required(),
    //     otherwise: Joi.optional(),
    // }).messages({
    //     "any.only": "Each reminderMode must be one of [EMAIL, NOTIFICATION, SMS]",
    //     "any.required": "reminderMode is required when category is TASK",
    //     "array.base": "reminderMode must be an array",
    // }),
    // // mode required only if category is TASK
    // mode: Joi.string().valid("CHAT", "CALL", "CALENDAR", "VIDEO", "CAMPAIGN").when("category", {
    //     is: "TASK",
    //     then: Joi.required(),
    // }),
    // origin: Joi.string().allow(null, ""),
});

export const updateMeeting = Joi.object().options({ abortEarly: false }).keys({
    meetingId: Joi.string().empty().required().trim(true).messages({
        "string.base": "meetingId is required",
        "string.empty": "meetingId is required",
        "any.required": "meetingId is required",
    }),
    ...meetingBase,
});

export const deleteMeeting = Joi.object().options({ abortEarly: false }).keys({
    meetingId: Joi.string().empty().required().trim(true).messages({
        "string.base": "meetingId is required",
        "string.empty": "meetingId is required",
        "any.required": "meetingId is required",
    }),
});

export const joinMeeting = Joi.object().options({ abortEarly: false }).keys({
    meetingId: Joi.string().empty().required().trim(true).messages({
        "string.base": "meetingId is required",
        "string.empty": "meetingId is required",
        "any.required": "meetingId is required",
    }),
    action: Joi.string().trim().valid("validate", "join").optional().messages({
        "any.only": "action must be either 'validate' or 'join'",
    }),
});