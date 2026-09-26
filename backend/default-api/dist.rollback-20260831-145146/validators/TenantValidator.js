"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.xmlCallLog = exports.updateGreeting = exports.validateForwardingActionType = void 0;
const joi_1 = __importDefault(require("joi"));
exports.validateForwardingActionType = joi_1.default.object({
    page: joi_1.default.number().integer().min(1).optional().messages({
        'number.base': 'Page must be a number',
        'number.integer': 'Page must be an integer',
        'number.min': 'Page must be greater than or equal to 1',
    }),
    limit: joi_1.default.number().integer().min(1).max(1000).optional().messages({
        'number.base': 'Limit must be a number',
        'number.integer': 'Limit must be an integer',
        'number.min': 'Limit must be greater than or equal to 1',
        'number.max': 'Limit cannot be more than 1000',
    }),
    filters: joi_1.default.array().allow(null, ""),
    search: joi_1.default.string().allow(null, ""),
    site_uuid: joi_1.default.string().allow(null, ""),
    type: joi_1.default.string()
        .valid('VOICEMAIL', 'EXTENSION', 'IVR', 'QUEUE', 'DEPARTMENT')
        .required()
        .messages({
        'any.required': 'Type is required',
        'any.only': 'Type must be one of: VOICEMAIL, EXTENSION, IVR, QUEUE or DEPARTMENT',
        'string.base': 'Type must be a string'
    }),
});
exports.updateGreeting = joi_1.default.object({
    greeting_uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Greeting UUID is required",
        "string.empty": "Greeting UUID is required",
        "any.required": "Greeting UUID is required",
    }),
    name: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Name is required",
        "string.empty": "Name is required",
        "any.required": "Name is required",
    }),
});
exports.xmlCallLog = joi_1.default.object({
    call_id: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Call ID is required",
        "string.empty": "Call ID is required",
        "any.required": "Call ID is required",
    }),
    type: joi_1.default.string()
        .valid('IVR', 'QUEUE', 'DEPARTMENT')
        .required()
        .messages({
        'any.required': 'Type is required',
        'any.only': 'Type must be one of: IVR, QUEUE or DEPARTMENT',
        'string.base': 'Type must be a string'
    }),
});
