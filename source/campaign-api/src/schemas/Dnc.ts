
import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();
const allowedFilterKeys = ["country"];
const dncFilterSchema = Joi.array().items(
  Joi.object({
    key: Joi.string().valid(...allowedFilterKeys).required(),
    value: Joi.alternatives().try(
      Joi.string(),
      Joi.number(),
      Joi.boolean(),
      Joi.object({
        label: Joi.string().allow("", null).optional(),
        value: Joi.alternatives().try(Joi.string(), Joi.number()).required(),
        prefix: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        countryPrefix: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
      }).unknown(true)
    ).required(),
  })
);

export const addNumberToDncValidation = Joi.object({
  name: Joi.string().empty().required().trim(true).messages({
    "string.base": "name is required",
    "string.empty": "name is required",
    "any.required": "name is required",
  }),
  phone: Joi.string().empty().required().trim(true).messages({
    "string.base": "phone is required",
    "string.empty": "phone is required",
    "any.required": "phone is required",
  }),
  email: Joi.string().optional().messages({
    "string.base": "email should be a type of string",
    "string.empty": "email cannot be an empty field",
    "any.required": "email is required",
  }),
  source: Joi.string()
    .valid("CALL", "SMS", "CAMPAIGN", "ALL")
    .optional()
    .messages({
      "string.base": "Source should be a string",
      "string.empty": "Source cannot be empty",
      "any.only": "Source must be one of CALL, SMS, CAMPAIGN, or ALL"
    }),
  /* Optional: the entry lapses on this day. The form sends an ISO string, or
     null/omits it for a permanent entry. */
  expires_at: Joi.date().iso().allow(null).optional().messages({
    "date.base": "Expiry date must be a valid date",
    "date.format": "Expiry date must be an ISO date",
  }),
  userDetail: userDetailSchema,
});

export const dncListValidation = Joi.object().options({ abortEarly: false }).keys({
  page: Joi.number().integer().min(1).optional().messages({
    'number.base': 'Page must be a number',
    'number.integer': 'Page must be an integer',
    'number.min': 'Page must be greater than or equal to 1',
  }),
  limit: Joi.number().integer().min(1).max(1000).optional().messages({
    'number.base': 'Limit must be a number',
    'number.integer': 'Limit must be an integer',
    'number.min': 'Limit must be greater than or equal to 1',
    'number.max': 'Limit cannot be more than 1000',
  }),
  sort: Joi.object({
    key: Joi.string().valid('createdAt', 'updatedAt').optional().messages({
      'string.base': 'Sort key must be a string',
      'string.empty': 'Sort key is required',
      'string.valid': 'Sort key must be "created_at" or "updated_at"',
    }),
    desc: Joi.boolean().optional().messages({
      'boolean.base': 'Sort descending (desc) must be a boolean',
    })
  }).optional().messages({
    'object.base': 'Sort must be an object',
  }),
  filters: Joi.alternatives().try(dncFilterSchema, Joi.valid(null, "")),
  filter_date: Joi.object({
    from: Joi.string().optional(),
    to: Joi.string().optional(),
  }).optional(),
  search: Joi.string().allow("").optional().messages({
    "string.base": "search should be a type of string",
    "any.required": "search is required",
  }),
  userDetail: userDetailSchema,
});


export const removeDncValidation = Joi.object().options({ abortEarly: false }).keys({
  dncId: Joi.string().empty().required().messages({
    'string.base': 'dncId is a required field',
    "string.empty": "dncId is a required field",
    'any.required': 'dncId is a required field',
  }),
  userDetail: userDetailSchema,
});

export const verifyDncValidation = Joi.object({
  phone: Joi.string().empty().required().trim(true).messages({
    "string.base": "phone is required",
    "string.empty": "phone is required",
    "any.required": "phone is required",
  }),
});

export const syncFtcDncValidation = Joi.object({
  createdDateFrom: Joi.string().trim().required().messages({
    "string.base": "createdDateFrom is required",
    "string.empty": "createdDateFrom is required",
    "any.required": "createdDateFrom is required",
  }),
  createdDateTo: Joi.string().trim().required().messages({
    "string.base": "createdDateTo is required",
    "string.empty": "createdDateTo is required",
    "any.required": "createdDateTo is required",
  }),
});
