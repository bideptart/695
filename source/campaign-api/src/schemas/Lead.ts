
import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();
const allowedFields = ['phone'];
const strictFilters = Joi.array().items(
    Joi.object({
        key: Joi.string().valid(...allowedFields).required(),
        value: Joi.alternatives().try(Joi.string(), Joi.number(), Joi.boolean()).required()
    })
);

export const paginationSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(200).default(25),
    search: Joi.string().allow('').trim().optional(),
    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required()
    }).optional(),

    // Strict filters validation
    filters: strictFilters,
    userDetail: userDetailSchema
}).unknown(false);

export const updateLeadValidation = Joi.object().options({
    abortEarly: false
}).keys({
    leadId: Joi.string().empty().required().messages({
        "string.base": "leadId is a required field.",
        "string.empty": "leadId is a required field.",
        "any.required": "leadId is a required field."
    }),
    firstName: Joi.string().empty().required().trim(true).messages({
        "string.base": "First Name is required.",
        "string.empty": "First Name is required.",
        "any.required": "First Name is required."
    }),

    middleName: Joi.string().trim(true).allow(null, ""),

    lastName: Joi.string().trim(true).allow(null, ""),

    email: Joi.string().trim(true).allow(null, ""),

    phone: Joi.string().empty().required().messages({
        "string.base": "Phone is a required field.",
        "any.required": "Phone is a required field."
    }),

    importantDate: Joi.string().trim(true).allow(null, ""),
    groupId: Joi.array().allow(null, ""),
    company: Joi.string().allow(null, ""),
    website: Joi.string().allow(null, ""),
    title: Joi.string().allow(null, ""),
    industry: Joi.string().allow(null, ""),
    twitter: Joi.string().allow(null, ""),
    facebook: Joi.string().allow(null, ""),
    linkedin: Joi.string().allow(null, ""),
    street: Joi.string().allow(null, ""),
    city: Joi.string().allow(null, ""),
    state: Joi.string().allow(null, ""),
    zipcode: Joi.string().allow(null, ""),
    description: Joi.string().allow(null, ""),
    country: Joi.object().allow(null, ""),
    userDetail: userDetailSchema
});

export const deleteLeadValidation = Joi.object().options({
    abortEarly: false
}).keys({
    leadId: Joi.string().empty().required().messages({
        "string.base": "leadId is a required field.",
        "string.empty": "leadId is a required field.",
        "any.required": "leadId is a required field."
    }),
    userDetail: userDetailSchema
});

export const leadListValidation = paginationSchema.append({
    groupId: Joi.string().allow('').optional()
});

export const memberLeadListValidation = paginationSchema.append({
    // groupId: Joi.string().allow('').optional()
});


// Group Validation schema
export const leadGroupUpsertValidation = Joi.object().options({ abortEarly: false }).keys({
    name: Joi.string().empty().required().trim(true).messages({
        "string.base": "name is required",
        "string.empty": "name is required",
        "any.required": "name is required",
    }),
    groupId: Joi.string().hex().length(24).optional(),
    userDetail: userDetailSchema
    // groupId: Joi.string().allow('').optional()
});

export const leadGroupListValidation = paginationSchema.append({});

export const leadGroupGlobalSearchValidation = Joi.object({
    searchText: Joi.string().allow('').trim().optional().default(''),
    limit: Joi.number().integer().min(1).max(200).default(2),
}).unknown(false);


export const leadGroupByIdValidation = Joi.object().options({ abortEarly: false }).keys({
    groupId: Joi.string().hex().length(24).required(),
    userDetail: userDetailSchema
}).unknown(false);

export const leadGroupDeleteValidation = Joi.object().options({ abortEarly: false }).keys({
    groupId: Joi.string().hex().length(24).required(),
    userDetail: userDetailSchema
}).unknown(false);
