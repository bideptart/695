import Joi from "joi";

export const notificationSend = Joi.object().options({ abortEarly: false }).keys({
    notification_payload: Joi.object().required().messages({
        "object.base": "Notification payload must be an object",
        "any.required": "Notification payload is required",
    }),
    notification_settings: Joi.object().required().messages({
        "object.base": "Notification settings must be an object",
        "any.required": "Notification settings is required",
    }),
});

export const emailValidation = Joi.object().options({ abortEarly: false }).keys({
    email: Joi.string().email().empty().required().trim(true).messages({
        "string.base": "Email should be a type of text",
        "string.email": "Please enter valid email address",
        "string.empty": "Email cannot be an empty",
        "any.required": "Email is a required",
    }),
    subject: Joi.string().empty().required().trim(true).messages({
        "string.base": "Subject is required",
        "string.empty": "Subject is required",
        "any.required": "Subject is required",
    }),
    body: Joi.string().empty().required().trim(true).messages({
        "string.base": "Body is required",
        "string.empty": "Body is required",
        "any.required": "Body is required",
    }),
    template: Joi.boolean().allow(null, ""),
    data: Joi.object().allow(null, ""),
});

export const smsValidation = Joi.object().options({ abortEarly: false }).keys({
    from: Joi.string().empty().required().messages({
        "string.base": "From is required",
        "string.empty": "From is required",
        "any.required": "From is required",
    }),
    to: Joi.string().empty().required().messages({
        "string.base": "To is required",
        "string.empty": "To is required",
        "any.required": "To is required",
    }),
    text: Joi.string().empty().required().messages({
        "string.base": "Text is required",
        "string.empty": "Text is required",
        "any.required": "Text is required",
    }),
    direction: Joi.string().allow(null, ""),
    to_tenant_uuid: Joi.string().allow(null, ""),
    to_user_uuid: Joi.string().allow(null, ""),
});

export const pushNotification = Joi.object().options({ abortEarly: false }).keys({
    domain: Joi.string().empty().required().trim(true).messages({
        "string.base": "Domain is required",
        "string.empty": "Domain is required",
        "any.required": "Domain is required",
    }),
    extension: Joi.string().empty().required().min(4).trim(true).messages({
        "string.base": "Extension is required",
        "string.empty": "Extension is required",
        "string.min": "Extension must be at least 4 characters",
        "any.required": "Extension is required",
    }),
    type: Joi.string().empty().required().valid("Audio", "Video").trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Type must be one of [Audio, Video]",
    }),
    callerId: Joi.string().empty().required().min(4).max(15).trim(true).messages({
        "string.base": "Caller ID is required",
        "string.empty": "Caller ID is required",
        "string.min": "Caller ID must be at least 4 characters",
        "string.max": "Caller ID must not exceed 15 characters",
        "any.required": "Caller ID is required",
    }),
    user: Joi.any().allow(null, ""),
});

export const normalPushNotification = Joi.object().options({ abortEarly: false }).keys({
    title: Joi.string().empty().required().trim(true).messages({
        "string.base": "Title is required",
        "string.empty": "Title is required",
        "any.required": "Title is required",
    }),
    body: Joi.string().empty().required().trim(true).messages({
        "string.base": "Body is required",
        "string.empty": "Body is required",
        "any.required": "Body is required",
    }),
    domain: Joi.string().empty().required().trim(true).messages({
        "string.base": "Domain is required",
        "string.empty": "Domain is required",
        "any.required": "Domain is required",
    }),
    extension: Joi.string().empty().required().min(4).trim(true).messages({
        "string.base": "Extension is required",
        "string.empty": "Extension is required",
        "string.min": "Extension must be at least 4 characters",
        "any.required": "Extension is required",
    }),
    type: Joi.string().empty().required().valid("Audio", "Video").trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Type must be one of [Audio, Video]",
    }),
    callerId: Joi.string().empty().required().min(4).max(15).trim(true).messages({
        "string.base": "Caller ID is required",
        "string.empty": "Caller ID is required",
        "string.min": "Caller ID must be at least 4 characters",
        "string.max": "Caller ID must not exceed 15 characters",
        "any.required": "Caller ID is required",
    }),
    user: Joi.any().allow(null, ""),

});
