import Joi from "joi";

export const uploadUrl = Joi.object().options({ abortEarly: false }).keys({
    uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "UUID is required",
        "string.empty": "UUID is required",
        "any.required": "UUID is required",
    }),
    type: Joi.string().empty().required().valid(
        "profile",
        "resource",
        "company_logo",
        "reports" /*MCM_REPORT_MAIL_V1*/,
        "recording",
        "greeting",
        "voicemail",
        "prompt",
        "chat",
        "contact",
        "slider_image",
        "video_recording",
        "mms",
        "ai",
        "fax",
    ).trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Invalid type.",
    }),
    file_name: Joi.string().empty().required().trim(true).messages({
        "string.base": "File name is required",
        "string.empty": "File name is required",
        "any.required": "File name is required",
    }),
});

export const deleteFile = Joi.object().options({ abortEarly: false }).keys({
    uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "UUID is required",
        "string.empty": "UUID is required",
        "any.required": "UUID is required",
    }),
    type: Joi.string().empty().required().valid(
        "profile",
        "recording",
        "greeting",
        "voicemail",
        "prompt",
        "chat",
        "contact",
        "slider_image",
        "video_recording",
        "mms",
        "ai",
        "fax",
    ).trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Invalid type.",
    }),
    file_name: Joi.string().empty().required().trim(true).messages({
        "string.base": "File name is required",
        "string.empty": "File name is required",
        "any.required": "File name is required",
    }),
});

export const getBucketSize = Joi.object().options({ abortEarly: false }).keys({
    uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "UUID is required",
        "string.empty": "UUID is required",
        "any.required": "UUID is required",
    }),
    type: Joi.string().optional().valid(
        "profile",
        "recording",
        "greeting",
        "voicemail",
        "prompt",
        "chat",
        "contact",
        "slider_image",
        "video_recording",
        "mms",
        "ai",
        "fax",
    ).trim(true).messages({
        "string.base": "Type must be a string",
        "any.only": "Invalid type.",
    }),
});
