import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();

export const createDispositionValidation = Joi.object({

    disposition: Joi.object({
        name: Joi.string().required().trim().messages({
            "any.required": "Disposition name is required",
        }),
        // colorCode: Joi.string()
        //     .pattern(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/)
        //     .default("#000000")
        //     .messages({
        //         "string.pattern.base": "Please provide a valid Hex color code",
        //     }),
        description: Joi.string().allow(null, ""),
    }).required(),

    // Validating the top-level enum
    dispositionType: Joi.string()
        .valid("SYSTEM", "AGENT")
        .required()
        .messages({
            "any.only": "Disposition Type must be either SYSTEM or AGENT",
        }),
    uuid: Joi.string().allow(null, ""),
    client_uuid: Joi.string().trim().optional().allow(null, ""),
    userDetail: userDetailSchema
});

export const dispositionUuidValidation = Joi.object().options({ abortEarly: false }).keys({
    uuid: Joi.string().empty().required().trim(true).messages({
        'string.base': 'Disposition uuid is required.',
        "string.empty": 'Disposition uuid is required.',
        "any.required": 'Disposition uuid is required.',
    }),
    userDetail: userDetailSchema
});

const allowedFields = ['name', 'type', 'dispositionType'];
const strictFilters = Joi.array().items(
    Joi.object({
        key: Joi.string().valid(...allowedFields).required(),
        value: Joi.alternatives().try(Joi.string(), Joi.number(), Joi.boolean()).required()
    })
);

export const DispositionPaginationSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(200).default(25),
    search: Joi.string().allow('').trim().optional(),
    client_uuid: Joi.string().allow('').trim().optional(),
    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required()
    }).optional(),

    // Strict filters validation
    filters: strictFilters,
    userDetail: userDetailSchema
}).unknown(false);

