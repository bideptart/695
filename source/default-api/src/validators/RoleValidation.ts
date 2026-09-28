import Joi from "joi";

export const customRoleUpsertValidation = Joi.object({
  uuid: Joi.string().optional().messages({
    "string.base": "uuid should be a type of string",
    "string.empty": "uuid cannot be an empty field",
  }),

  role_uuid: Joi.string().when('uuid', {
    is: Joi.exist(),
    then: Joi.string().optional(),
    otherwise: Joi.string().required(),
  }).messages({
    "string.base": "role_uuid should be a type of string",
    "string.empty": "role_uuid cannot be an empty field",
    "any.required": "role_uuid is required",
  }),

  name: Joi.string().required().messages({
    'string.base': 'name should be a string',
    'string.empty': 'name cannot be empty',
    'any.required': 'name is required',
  }),

  permission: Joi.object().when('uuid', {
    is: Joi.exist(),
    then: Joi.object().optional(),
    otherwise: Joi.object().required(),
  }).messages({
    'object.base': 'Permission must be a valid JSON object',
    'any.required': 'Permission is required',
  }),

  description: Joi.string().when('uuid', {
    is: Joi.exist(),
    then: Joi.string().optional(),
    otherwise: Joi.string().required(),
  }).messages({
    'string.base': 'description should be a string',
    'string.empty': 'description cannot be empty',
    'any.required': 'description is required',
  }),
});

export const customRoleListValidation = Joi.object({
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
  sort_col: Joi.string().optional().allow('').messages({
    "string.base": "sort_col should be of type string",
    "string.empty": "sort_col can not be empty",
    "any.required": "sort_col is required",
  }),
  sort_dir: Joi.string().optional().allow('').messages({
    "string.base": "sort_dir is required",
    "string.empty": "sort_dir is required",
    "any.required": "sort_dir is required",
  })
});

export const checkUserPermissionValidation = Joi.object({
  user_uuid: Joi.string().required().messages({
    'string.base': 'user_uuid should be a string',
    'string.empty': 'user_uuid cannot be empty',
    'any.required': 'user_uuid is required',
  }),
});
