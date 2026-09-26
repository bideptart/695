"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const joi_1 = __importDefault(require("joi"));
const inputSecurity_1 = require("../utils/inputSecurity");
const plainText = (value, helpers) => {
    if ((0, inputSecurity_1.hasHtmlMarkup)(value)) {
        return helpers.error("string.html");
    }
    return value.trim();
};
const validator = joi_1.default.object({
    name: joi_1.default.string().required().custom(plainText).messages({
        "string.html": "Site name cannot contain HTML markup.",
    }),
    address: joi_1.default.string().required(),
    state: joi_1.default.string().required(),
    city: joi_1.default.string().required(),
    country: joi_1.default.string().required(),
    postal_code: joi_1.default.string().optional(),
    caller_id_type: joi_1.default.string().optional(),
    caller_id_name: joi_1.default.string().optional(),
    timezone: joi_1.default.string().required(),
    // time_format: Joi.string().required(),
    // language: Joi.string().required(),
    // greeting_language: Joi.string().required(),
    // regional_format: Joi.string().required(),
    // business_hour_type: Joi.string().required(),
    // business_hour_value: Joi.string().optional(),
});
exports.default = validator;
