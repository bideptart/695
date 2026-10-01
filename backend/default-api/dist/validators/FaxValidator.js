"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buyFaxDidNumberValidation = exports.availableDidNumbersValidation = exports.paginationCountryListSchema = exports.reserveFaxDidNumberValidation = exports.listDidSchema = void 0;
const joi_1 = __importDefault(require("joi"));
exports.listDidSchema = joi_1.default.object({
    page: joi_1.default.number().integer().min(1).required(),
    limit: joi_1.default.number().integer().min(1).required(),
    search: joi_1.default.string().allow("").default(""),
    client_uuid: joi_1.default.string().trim().allow("", null).optional(),
}).min(1).required();
exports.reserveFaxDidNumberValidation = joi_1.default.object({
    did_number: joi_1.default.string().trim().required().messages({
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
exports.paginationCountryListSchema = joi_1.default.object({
    page: joi_1.default.number().integer().min(1).default(1),
    limit: joi_1.default.number().integer().min(1).max(500).default(25),
    search: joi_1.default.string().allow("").trim().optional(),
    sort: joi_1.default.object({
        key: joi_1.default.string().required(),
        desc: joi_1.default.boolean().required(),
    }).optional(),
    filters: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().valid(...countryAllowedFields).required(),
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean()).required(),
    })).optional(),
}).unknown(false);
exports.availableDidNumbersValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    country_code: joi_1.default.string().trim().length(2).uppercase().required().messages({
        "string.base": "Country code is required.",
        "string.empty": "Country code is required.",
        "string.length": "Country code must be exactly 2 characters.",
        "any.required": "Country code is required.",
    }),
    number_type: joi_1.default.string().trim().valid("local", "toll_free", "mobile", "national").required().messages({
        "string.base": "Number type is required.",
        "string.empty": "Number type is required.",
        "any.only": "Number type must be one of local, toll_free, mobile, or national.",
        "any.required": "Number type is required.",
    }),
    national_destination_code: joi_1.default.number().allow("", null).optional(),
    state: joi_1.default.string().trim().allow("", null).optional(),
    locality: joi_1.default.string().trim().allow("", null).optional(),
    administrative_area: joi_1.default.string().trim().allow("", null).optional(),
    rate_center: joi_1.default.string().trim().allow("", null).optional(),
    did_filter_type: joi_1.default.string().trim().allow("", null).optional(),
});
exports.buyFaxDidNumberValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    did_number: joi_1.default.string().trim().required().messages({
        "string.empty": "DID number is required.",
        "any.required": "DID number is required.",
    }),
    country_name: joi_1.default.string().trim().required().messages({
        "string.empty": "Country name is required.",
        "any.required": "Country name is required.",
    }),
    country_iso: joi_1.default.string().trim().length(2).uppercase().required().messages({
        "string.length": "Country iso must be exactly 2 characters.",
        "any.required": "Country iso is required.",
    }),
    package_uuid: joi_1.default.string().trim().uuid().required().messages({
        "string.guid": "Package uuid must be a valid UUID.",
        "any.required": "Package uuid is required.",
    }),
    city: joi_1.default.string().trim().allow("", null).optional(),
    state: joi_1.default.string().trim().allow("", null).optional(),
    did_type: joi_1.default.string().trim().uppercase().valid("L", "T").default("L"),
    features: joi_1.default.array().items(joi_1.default.string()).default([]),
    reservation_id: joi_1.default.string().trim().allow("", null).optional(),
    payment_method_id: joi_1.default.string().trim().required().messages({
        "string.empty": "Payment method id is required.",
        "any.required": "Payment method id is required.",
    }),
    /*MCM_FAX_PURCHASE_RULES_V1*/
    assign_to_user_uuid: joi_1.default.string().trim().uuid().allow("", null).optional().messages({
        "string.guid": "assign_to_user_uuid must be a valid UUID.",
    }),
    save: joi_1.default.boolean().default(false),
}).unknown(false);
