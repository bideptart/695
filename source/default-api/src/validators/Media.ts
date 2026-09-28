import Joi from "joi";

export const uploadUrl = Joi.object()
    .options({ abortEarly: false })
    .keys({
        uuid: Joi.string().empty().required().trim(true).messages({
            "string.base": "UUID is required",
            "string.empty": "UUID is required",
            "any.required": "UUID is required",
        }),
        type: Joi.string().empty().required().valid('profile', 'recording').trim(true).messages({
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

export const deleteFile = Joi.object()
    .options({ abortEarly: false })
    .keys({
        uuid: Joi.string().empty().required().trim(true).messages({
            "string.base": "UUID is required",
            "string.empty": "UUID is required",
            "any.required": "UUID is required",
        }),
        type: Joi.string().empty().required().valid('profile', 'recording').trim(true).messages({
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
