import Joi from "joi";

export const BillingListValidator = Joi.object({
    company_uuid: Joi.string().uuid().required(),
    type: Joi.string()
        .valid("TOPUP", "DID Charges", "DID_CHARGES", "TRIAL_PLAN")
        .optional(),
    page: Joi.number().optional(),
    limit: Joi.number().optional(),
    sort_col: Joi.string().optional(),
    sort_dir: Joi.string().valid("ASC", "DESC").optional(),
    filter: Joi.array().items(
        Joi.object({
            key: Joi.string().required(),
            value: Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.boolean()
            ).required(),
        })
    ).optional(),
    search: Joi.string().optional(),
});