import Joi from "joi";

export const listDidSchema = Joi.object({
    page: Joi.number().integer().min(1).required(),
    limit: Joi.number().integer().min(1).required(),
    search: Joi.string().allow("").default(""),
    client_uuid: Joi.string().trim().allow("", null).optional(),
}).min(1).required();

export const reserveFaxDidNumberValidation = Joi.object({
    did_number: Joi.string().trim().required().messages({
        "string.empty": "DID number is required.",
        "any.required": "DID number is required.",
    }),
}).unknown(false);

const countryAllowedFields = [
    "status",
    "isInTop",
    "availableStatus.LOCAL_DID",
    "availableStatus.TOLLFREE_DID",
    "availableStatus.MOBILE_DID",
];

export const paginationCountryListSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(500).default(25),
    search: Joi.string().allow("").trim().optional(),
    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required(),
    }).optional(),
    filters: Joi.array().items(
        Joi.object({
            key: Joi.string().valid(...countryAllowedFields).required(),
            value: Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.boolean(),
            ).required(),
        }),
    ).optional(),
}).unknown(false);

export const availableDidNumbersValidation = Joi.object().options({ abortEarly: false }).keys({
    country_code: Joi.string().trim().length(2).uppercase().required().messages({
        "string.base": "Country code is required.",
        "string.empty": "Country code is required.",
        "string.length": "Country code must be exactly 2 characters.",
        "any.required": "Country code is required.",
    }),
    number_type: Joi.string().trim().valid("local", "toll_free", "mobile", "national").required().messages({
        "string.base": "Number type is required.",
        "string.empty": "Number type is required.",
        "any.only": "Number type must be one of local, toll_free, mobile, or national.",
        "any.required": "Number type is required.",
    }),
    national_destination_code: Joi.number().allow("", null).optional(),
    state: Joi.string().trim().allow("", null).optional(),
    locality: Joi.string().trim().allow("", null).optional(),
    administrative_area: Joi.string().trim().allow("", null).optional(),
    rate_center: Joi.string().trim().allow("", null).optional(),
    did_filter_type: Joi.string().trim().allow("", null).optional(),
});

export const buyFaxDidNumberValidation = Joi.object().options({ abortEarly: false }).keys({
    did_number: Joi.string().trim().required().messages({
        "string.empty": "DID number is required.",
        "any.required": "DID number is required.",
    }),
    country_name: Joi.string().trim().required().messages({
        "string.empty": "Country name is required.",
        "any.required": "Country name is required.",
    }),
    country_iso: Joi.string().trim().length(2).uppercase().required().messages({
        "string.length": "Country iso must be exactly 2 characters.",
        "any.required": "Country iso is required.",
    }),
    package_uuid: Joi.string().trim().uuid().required().messages({
        "string.guid": "Package uuid must be a valid UUID.",
        "any.required": "Package uuid is required.",
    }),
    city: Joi.string().trim().allow("", null).optional(),
    state: Joi.string().trim().allow("", null).optional(),
    did_type: Joi.string().trim().uppercase().valid("L", "T").default("L"),
    features: Joi.array().items(Joi.string()).default([]),
    reservation_id: Joi.string().trim().allow("", null).optional(),
    payment_method_id: Joi.string().trim().required().messages({
        "string.empty": "Payment method id is required.",
        "any.required": "Payment method id is required.",
    }),
    save: Joi.boolean().default(false),
}).unknown(false);
