"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.meetingListAdmin = exports.saveAccessTokenValidation = void 0;
const joi_1 = __importDefault(require("joi"));
const CommonValidator_1 = require("./CommonValidator");
exports.saveAccessTokenValidation = joi_1.default.object()
    .options({ abortEarly: false }) // Show all validation errors at once
    .keys({
    type: joi_1.default.string().valid("google", "outlook").required().messages({
        "any.only": "Type must be either 'google' or 'outlook'.",
        "string.empty": "Type is required.",
        "any.required": "Type is required.",
    }),
    token: joi_1.default.string().allow(null, "")
});
exports.meetingListAdmin = CommonValidator_1.commonValidationList.keys({
    company_uuid: joi_1.default.string().uuid().required().messages({
        "string.guid": "Company UUID must be a valid UUID.",
        "string.empty": "Please select company.",
        "any.required": "Please select company.",
    }),
});
