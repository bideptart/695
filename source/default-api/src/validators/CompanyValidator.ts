import Joi from "joi";

export const memberListvalidator = Joi.object({
    company_uuid: Joi.string().uuid().required(),
    page: Joi.number().optional(),
    limit: Joi.number().optional(),
    sort_col: Joi.string().optional(),
    sort_dir: Joi.string().valid("ASC", "DESC").optional(),
    search: Joi.string().optional(),
    filter: Joi.array().items(
        Joi.object({
            key: Joi.string().required(),
            value: Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.boolean(),
                Joi.object({
                    from: Joi.string().required(),
                    to: Joi.string().required()
                })
            ).required(),
            filter_type: Joi.string().optional()
        })
    ).optional()
});