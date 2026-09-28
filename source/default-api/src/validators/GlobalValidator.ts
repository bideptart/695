import Joi from "joi";

export const globalSearchValidation = Joi.object({
  searchText: Joi.string().trim().min(2).required().messages({
    "string.base": "searchText should be a type of string",
    "string.empty": "searchText is required",
    "string.min": "Search must be at least 2 characters",
    "any.required": "searchText is required",
  }),
  limit: Joi.number().integer().min(1).max(50).optional().messages({
    "number.base": "limit must be a number",
    "number.integer": "limit must be an integer",
    "number.min": "limit must be greater than or equal to 1",
    "number.max": "limit cannot be more than 50",
  }),
});
