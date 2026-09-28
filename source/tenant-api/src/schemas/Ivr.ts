import Joi from "joi";

const siteObject = Joi.object({
    label: Joi.string().trim().required(),
    value: Joi.string().guid().required(),
});

export const upsertIvr = Joi.object({
    site: Joi.string()
        .required()
        .custom((value, helpers) => {
            try {
                const { error } = siteObject.validate(JSON.parse(value));
                return error ? helpers.error("any.invalid") : value;
            } catch {
                return helpers.error("any.invalid");
            }
        })
        .messages({
            "any.required": "Site is required.",
            "string.empty": "Site is required.",
            "any.invalid": "Site must be JSON with label and value.",
        }),
}).unknown(true);
