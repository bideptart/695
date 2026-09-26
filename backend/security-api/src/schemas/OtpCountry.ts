import Joi from "joi";

const otpCountryRow = Joi.object()
  .options({ abortEarly: false })
  .keys({
    source_id: Joi.number().integer().allow(null).optional(),
    countrycode: Joi.string().allow("", null).optional(),
    alpha2code: Joi.string().trim().min(2).max(3).required().messages({
      "string.base": "alpha2code is required",
      "string.empty": "alpha2code is required",
      "any.required": "alpha2code is required",
    }),
    countryprefix: Joi.string().allow("", null).optional(),
    currency: Joi.string().allow("", null).optional(),
    countryname: Joi.string().allow("", null).optional(),
    otp_allowed: Joi.boolean().optional(),
  });

export const otpCountryBootstrap = Joi.object()
  .options({ abortEarly: false })
  .keys({
    countries: Joi.array().items(otpCountryRow).min(1).required(),
    actor_uuid: Joi.string().allow("", null).optional(),
  });

export const otpCountryUpdate = Joi.object()
  .options({ abortEarly: false })
  .keys({
    countries: Joi.array()
      .items(
        Joi.object({
          alpha2code: Joi.string().trim().min(2).max(3).required(),
          otp_allowed: Joi.boolean().required(),
        }),
      )
      .min(1)
      .required(),
    actor_uuid: Joi.string().allow("", null).optional(),
  });

export const otpCountryCheck = Joi.object()
  .options({ abortEarly: false })
  .keys({
    country: Joi.string().trim().min(2).max(3).required().messages({
      "string.base": "country is required",
      "string.empty": "country is required",
      "any.required": "country is required",
    }),
  });
