import Joi from "joi";

export const validateForwardingActionType = Joi.object({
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
  filters: Joi.array().allow(null, ""),
  search: Joi.string().allow(null, ""),
  site_uuid: Joi.string().allow(null, ""),
  type: Joi.string()
    .valid('VOICEMAIL', 'EXTENSION', 'IVR', 'QUEUE', 'DEPARTMENT')
    .required()
    .messages({
      'any.required': 'Type is required',
      'any.only': 'Type must be one of: VOICEMAIL, EXTENSION, IVR, QUEUE or DEPARTMENT',
      'string.base': 'Type must be a string'
    }),
});

export const updateGreeting = Joi.object({
  greeting_uuid: Joi.string().empty().required().trim(true).messages({
    "string.base": "Greeting UUID is required",
    "string.empty": "Greeting UUID is required",
    "any.required": "Greeting UUID is required",
  }),
  name: Joi.string().empty().required().trim(true).messages({
    "string.base": "Name is required",
    "string.empty": "Name is required",
    "any.required": "Name is required",
  }),
});

export const xmlCallLog = Joi.object({
  call_id: Joi.string().empty().required().trim(true).messages({
    "string.base": "Call ID is required",
    "string.empty": "Call ID is required",
    "any.required": "Call ID is required",
  }),
  type: Joi.string()
    .valid('IVR', 'QUEUE', 'DEPARTMENT')
    .required()
    .messages({
      'any.required': 'Type is required',
      'any.only': 'Type must be one of: IVR, QUEUE or DEPARTMENT',
      'string.base': 'Type must be a string'
    }),
});
