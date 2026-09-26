"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.otpCountriesUpdate = void 0;
const joi_1 = __importDefault(require("joi"));
exports.otpCountriesUpdate = joi_1.default.object({
    countries: joi_1.default.array()
        .items(joi_1.default.object({
        alpha2code: joi_1.default.string().trim().min(2).max(3).required().messages({
            "string.base": "Country code is required",
            "string.empty": "Country code is required",
            "any.required": "Country code is required",
        }),
        otp_allowed: joi_1.default.boolean().required().messages({
            "boolean.base": "OTP allowed flag must be true or false",
            "any.required": "OTP allowed flag is required",
        }),
    }))
        .min(1)
        .required()
        .messages({
        "array.base": "Countries must be an array",
        "array.empty": "Countries are required",
        "array.min": "At least one country is required",
        "any.required": "Countries are required",
    }),
});
