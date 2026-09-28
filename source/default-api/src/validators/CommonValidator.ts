import Joi, { any } from "joi";
import { services, types } from "@/models/Admin/SmsRate";

//Mobile or Landline
export const joiType = Joi.string()
    .valid(...types)
    .required()
    .messages({
        "any.only": `Type must be one of the following: ${types.join(", ")}.`,
        "any.required": "Type is a required field.",
    });

// CALL, SMS, FAX, MMS, DID, or BUNDLE
export const joiService = Joi.string()
    .trim()
    .uppercase()
    .valid(...services)
    .required()
    .messages({
        "any.only": `Service must be one of the following: ${services.join(", ")}.`,
        "any.required": "Service is a required field.",
    });

export const joiRatecardUUID = Joi.string()
    .uuid()
    .required()
    .messages({
        "string.base": "RatecardId is a required field.",
        "string.empty": "RatecardId is a required field.",
        "any.required": "RatecardId is a required field.",
    });
    
export const joiUUID = Joi.string()
    .uuid()
    .required()
    .max(36)
    .messages({
        "string.base": "UUID is a required field.",
        "string.empty": "UUID is a required field.",
        "any.required": "UUID is a required field.",
    });

export const ratecardUpsertValidation = Joi.object().options({
    abortEarly: false
}).keys({
    uuid: Joi.string().required().max(36),
    name: Joi.string().required().min(3).max(30),
    service: Joi.string().valid("CALL", "SMS", "FAX", "MMS", "DID").required(),
});

export const commonValidationList = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().integer().min(1).optional().messages({
        "number.base": "Page must be a number",
        "number.integer": "Page must be an integer",
        "number.min": "Page must be at least 1",
    }),
    limit: Joi.number().integer().min(1).optional().messages({
        "number.base": "Limit must be a number",
        "number.integer": "Limit must be an integer",
        "number.min": "Limit must be at least 1",
    }),
    filter: Joi.array().items(
        Joi.object({
            key: Joi.string().required(),
            value: Joi.any().required()
        })
    ).optional().messages({
        "array.base": "Filters must be an array",
        "object.base": "Each filter must be an object",
        "any.required": "Each filter must have a key and value"
    }),
    search: Joi.string().optional().messages({
        "string.base": "Search must be a string",
    }),
    sortKey: Joi.string().optional(),
    sortOrder: Joi.number().valid(1, -1).optional(),
});
