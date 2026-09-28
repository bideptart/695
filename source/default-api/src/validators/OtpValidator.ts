import Joi from "joi";

export const otpCountriesUpdate = Joi.object({
    countries: Joi.array()
        .items(
            Joi.object({
                alpha2code: Joi.string().trim().min(2).max(3).required().messages({
                    "string.base": "Country code is required",
                    "string.empty": "Country code is required",
                    "any.required": "Country code is required",
                }),
                otp_allowed: Joi.boolean().required().messages({
                    "boolean.base": "OTP allowed flag must be true or false",
                    "any.required": "OTP allowed flag is required",
                }),
            }),
        )
        .min(1)
        .required()
        .messages({
            "array.base": "Countries must be an array",
            "array.empty": "Countries are required",
            "array.min": "At least one country is required",
            "any.required": "Countries are required",
        }),
});
