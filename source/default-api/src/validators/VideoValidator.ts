import Joi from "joi";

export const hashDecodeUserInfoValidation = Joi.object({
  hash: Joi.string().required().messages({
    "string.base": "Hash should be of type string",
    "string.empty": "Hash can not be empty",
    "any.required": "Hash is required",
  })
});