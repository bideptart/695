import Joi from "joi";

export const otpDestinationValidate = Joi.object()
  .options({ abortEarly: false })
  .keys({
    phone: Joi.string().trim().min(5).max(25).required().messages({
      "string.base": "phone is required",
      "string.empty": "phone is required",
      "any.required": "phone is required",
    }),
    owned_did: Joi.boolean().optional(),
  });
