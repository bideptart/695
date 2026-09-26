"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getProratedCostValidation = exports.buyExtraStorageValidation = exports.getSmsRateValidation = exports.getRateValidation = exports.planRenewValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.planRenewValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    plan_uuid: joi_1.default.string().empty().required().messages({
        "string.base": "PlanId is a required field.",
        "string.empty": "PlanId is a required field.",
        "any.required": "PlanId is a required field."
    }),
    company_uuid: joi_1.default.string().empty().required().messages({
        "string.base": "CompanyId is a required field.",
        "string.empty": "CompanyId is a required field.",
        "any.required": "CompanyId is a required field."
    }),
    payment_method_id: joi_1.default.string().allow(null, ""),
    currency: joi_1.default.string().allow(null, ""),
    card_id: joi_1.default.string().allow(null, ""),
    type: joi_1.default.string().allow(null, ""),
});
exports.getRateValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: joi_1.default.string().empty().required().messages({
        "string.base": "RatecardId is a required field.",
        "string.empty": "RatecardId is a required field.",
        "any.required": "RatecardId is a required field."
    }),
    alpha2code: joi_1.default.array()
        .items(joi_1.default.string().trim().required())
        .min(1)
        .required()
        .messages({
        "array.base": "alpha2code must be an array.",
        "array.min": "alpha2code must contain at least one country code.",
        "any.required": "alpha2code is a required field.",
        "string.base": "Each alpha2code must be a string.",
        "string.empty": "Each alpha2code cannot be empty."
    }),
    type: joi_1.default.string().valid("sms", "fax", "mms", "call").required().messages({
        "any.only": "Type must be 'sms', 'fax', 'mms', or 'call'.",
        "any.required": "Type is a required field."
    }),
    price: joi_1.default.number().required().messages({
        "number.base": "Price must be a number.",
        "any.required": "Price is a required field."
    }),
});
exports.getSmsRateValidation = joi_1.default.object().options({
    abortEarly: false,
}).keys({
    segment: joi_1.default.number().required().messages({
        "number.base": "Segment must be a number.",
        "any.required": "Segment is a required field."
    }),
    phone: joi_1.default.string().required().messages({
        "string.base": "RatecardId is a required field.",
        "string.empty": "RatecardId is a required field.",
        "any.required": "RatecardId is a required field."
    }),
    alpha2code: joi_1.default.string().trim().length(2).uppercase().required().messages({
        "string.base": "Alpha2code must be a string.",
        "string.empty": "Alpha2code is a required field.",
        "string.length": "Alpha2code must be exactly 2 characters.",
        "any.required": "Alpha2code is a required field."
    }),
});
exports.buyExtraStorageValidation = joi_1.default.object().options({
    abortEarly: false,
}).keys({
    extra_storage_space: joi_1.default.number().positive().required().messages({
        "number.base": "extra_storage_space must be a number.",
        "number.positive": "extra_storage_space must be greater than 0.",
        "any.required": "extra_storage_space is required.",
    }),
    payment_method_id: joi_1.default.string().trim().allow(null, ""),
    card_id: joi_1.default.string().trim().allow(null, ""),
}).or("payment_method_id", "card_id").messages({
    "object.missing": "Either payment_method_id or card_id is required.",
});
exports.getProratedCostValidation = joi_1.default.object().options({
    abortEarly: false,
}).keys({
    cost: joi_1.default.number().positive().required().messages({
        "number.base": "cost must be a number.",
        "number.positive": "cost must be greater than 0.",
        "any.required": "cost is required.",
    }),
});
