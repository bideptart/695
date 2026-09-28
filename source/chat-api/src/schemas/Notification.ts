import Joi from "joi";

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
    meetingId: Joi.string().empty().required().trim(true).messages({
        "string.base": "Meeting ID is required",
        "string.empty": "Meeting ID is required",
        "any.required": "Meeting ID is required",
    }),
});