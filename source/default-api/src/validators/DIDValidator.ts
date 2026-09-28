import Joi from "joi";

export const listValidator = Joi.object({
    area: Joi.string().optional(),  // `area` is optional
    type: Joi.string().valid('N', 'L', 'T').required(),
});

export const didUploadValidator = Joi.object({
    file: Joi.any().required().custom((value, helpers) => {
        if (!value || !value.originalname) {
            return helpers.error("any.required");
        }
        return value;
    }),
    company_uuid: Joi.string().required(),
});
export const addDidValidator = Joi.object({
    did_number: Joi.string().required(),
    did_name: Joi.string().required(),
    did_country: Joi.string().required(),
    did_city: Joi.string().required(),
    did_state: Joi.string().required(),
    did_type: Joi.string().valid("L", "N", "T", "M").required(),
    monthly_cost: Joi.number().required(),
    company_uuid: Joi.string().required(),
});

export const assignValidator = Joi.object({
    id: Joi.string().required(),
    user_uuid: Joi.string().required(),
    country: Joi.string().required(),
    city: Joi.string().required(),
    extension: Joi.number().required().min(1000).max(9999),
    name: Joi.string().required(),
    state: Joi.string().optional(),
});

export const forwardingValidator = Joi.object({
    uuid: Joi.string().required(),
    forward_call_actions: Joi.object().required()
});

export const didProofTypesValidation = Joi.object({
    type: Joi.string()
        .valid("address", "personal", "business")
        .required()
        .messages({
            "any.required": "The type field is required.",
            "any.only": "The type must be address, personal, or business.",
            "string.base": "The type must be a valid string."
        })
});

export const didUnassignedValidator = Joi.object({
    company_uuid: Joi.string().required()
});

export const actionDidValidator = Joi.object({
    action: Joi.string().valid('renew', 'activate', 'deactivate').required(),
    company_uuid: Joi.string().required()
});

export const releasedNumberListingValidator = Joi.object({
    company_uuid: Joi.string().required(),
    limit: Joi.number().integer().min(1).optional(),
    page: Joi.number().integer().min(1).optional(),
    search: Joi.string().allow("", null).optional(),
    sort_col: Joi.string().optional(),
    sort_dir: Joi.string().valid("ASC", "DESC", "asc", "desc").optional(),
});

