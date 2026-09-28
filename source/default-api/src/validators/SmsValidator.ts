import Joi from "joi";

export const sendSmsOtpValidation = Joi.object().options({ abortEarly: false }).keys({
    phone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Phone is required",
        "string.empty": "Phone is required",
        "any.required": "Phone is required",
    }),
    country: Joi.string().allow(null, "").optional().trim(true).messages({
        "string.base": "Country should be a string",
    }),
    device_id: Joi.string().allow(null, "").optional().messages({
        "string.base": "device_id should be of type string",
    }),
});

export const integrateSocialMediaChannelValidation = Joi.object()
    .options({ abortEarly: false }) // Show all validation errors at once
    .keys({
        type: Joi.string().valid("facebook", "instagram", "whatsapp", "telegram").required().messages({
            "any.only": "Type must be either 'facebook', 'instagram', 'whatsapp' or 'telegram'.",
            "string.empty": "Type is required.",
            "any.required": "Type is required.",
        }),
        username: Joi.string().empty().required().messages({
            "string.base": "username is a required field.",
            "string.empty": "username is a required field.",
            "any.required": "username is a required field."
        }),
        token: Joi.string().empty().required().messages({
            "string.base": "token is a required field.",
            "string.empty": "token is a required field.",
            "any.required": "token is a required field."
        }),
        channel_members: Joi.array().min(1).required().messages({
            "array.base": "Channel members is a required field.",
            "array.min": "At least one channel member is required.",
            "any.required": "Channel members is a required field."
        }),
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
});

export const normalPushNotificationValidation = Joi.object().options({ abortEarly: false }).keys({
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
    source: Joi.string().allow(null, ""),
    type: Joi.string().allow(null, ""),
    title: Joi.string().empty().required().trim(true).messages({
        "string.base": "Title is required",
        "string.empty": "Title is required",
        "any.required": "Title is required",
    }),
    body: Joi.string().allow(null, ""),
    chatId: Joi.string().allow(null, ""),
});

