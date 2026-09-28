import Joi from "joi";
import { hasHtmlMarkup } from "@/utils/inputSecurity";

const plainText = (value: string, helpers: Joi.CustomHelpers) => {
    if (hasHtmlMarkup(value)) {
        return helpers.error("string.html");
    }

    return value.trim();
};

const validator = Joi.object({
    name: Joi.string().required().custom(plainText).messages({
        "string.html": "Site name cannot contain HTML markup.",
    }),
    address: Joi.string().required(),
    state: Joi.string().required(),
    city: Joi.string().required(),
    country: Joi.string().required(),
    postal_code: Joi.string().optional(),
    caller_id_type: Joi.string().optional(),
    caller_id_name: Joi.string().optional(),
    timezone: Joi.string().required(),
    // time_format: Joi.string().required(),
    // language: Joi.string().required(),
    // greeting_language: Joi.string().required(),
    // regional_format: Joi.string().required(),
    // business_hour_type: Joi.string().required(),
    // business_hour_value: Joi.string().optional(),
});

export default validator;

