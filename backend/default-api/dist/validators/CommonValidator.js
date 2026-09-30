"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.commonValidationList = exports.ratecardUpsertValidation = exports.joiUUID = exports.joiRatecardUUID = exports.joiService = exports.joiType = void 0;
const joi_1 = __importDefault(require("joi"));
const SmsRate_1 = require("../models/Admin/SmsRate");
//Mobile or Landline
exports.joiType = joi_1.default.string()
    .valid(...SmsRate_1.types)
    .required()
    .messages({
    "any.only": `Type must be one of the following: ${SmsRate_1.types.join(", ")}.`,
    "any.required": "Type is a required field.",
});
// CALL, SMS, FAX, MMS, DID, or BUNDLE
exports.joiService = joi_1.default.string()
    .trim()
    .uppercase()
    .valid(...SmsRate_1.services)
    .required()
    .messages({
    "any.only": `Service must be one of the following: ${SmsRate_1.services.join(", ")}.`,
    "any.required": "Service is a required field.",
});
exports.joiRatecardUUID = joi_1.default.string()
    .uuid()
    .required()
    .messages({
    "string.base": "RatecardId is a required field.",
    "string.empty": "RatecardId is a required field.",
    "any.required": "RatecardId is a required field.",
});
exports.joiUUID = joi_1.default.string()
    .uuid()
    .required()
    .max(36)
    .messages({
    "string.base": "UUID is a required field.",
    "string.empty": "UUID is a required field.",
    "any.required": "UUID is a required field.",
});
exports.ratecardUpsertValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    uuid: joi_1.default.string().required().max(36),
    name: joi_1.default.string().required().min(3).max(30),
    service: joi_1.default.string().valid("CALL", "SMS", "FAX", "MMS", "DID").required(),
});
exports.commonValidationList = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().integer().min(1).optional().messages({
        "number.base": "Page must be a number",
        "number.integer": "Page must be an integer",
        "number.min": "Page must be at least 1",
    }),
    limit: joi_1.default.number().integer().min(1).optional().messages({
        "number.base": "Limit must be a number",
        "number.integer": "Limit must be an integer",
        "number.min": "Limit must be at least 1",
    }),
    filter: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().required(),
        value: joi_1.default.any().required()
    })).optional().messages({
        "array.base": "Filters must be an array",
        "object.base": "Each filter must be an object",
        "any.required": "Each filter must have a key and value"
    }),
    search: joi_1.default.string().optional().messages({
        "string.base": "Search must be a string",
    }),
    sortKey: joi_1.default.string().optional(),
    sortOrder: joi_1.default.number().valid(1, -1).optional(),
});
