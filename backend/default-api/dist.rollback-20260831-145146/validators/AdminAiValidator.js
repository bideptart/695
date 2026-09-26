"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiVoiceEnabledValidation = exports.aiVoicePreviewValidation = exports.updateChatPromptValidation = exports.updateVoicePromptValidation = exports.updateWelcomeGreetingValidation = exports.aiVoiceListValidation = exports.activeAgentsListValidation = void 0;
const joi_1 = __importDefault(require("joi"));
const CommonValidator_1 = require("./CommonValidator");
exports.activeAgentsListValidation = CommonValidator_1.commonValidationList;
exports.aiVoiceListValidation = CommonValidator_1.commonValidationList;
exports.updateWelcomeGreetingValidation = joi_1.default.object({
    uuid: joi_1.default.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.guid": "UUID must be a valid UUID.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    welcome_greeting: joi_1.default.string().trim().required().messages({
        "string.base": "Welcome greeting must be a string.",
        "string.empty": "Welcome greeting is required.",
        "any.required": "Welcome greeting is required.",
    }),
});
exports.updateVoicePromptValidation = joi_1.default.object({
    uuid: joi_1.default.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.guid": "UUID must be a valid UUID.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    voicePrompt: joi_1.default.string().trim().required().messages({
        "string.base": "Voice prompt must be a string.",
        "string.empty": "Voice prompt is required.",
        "any.required": "Voice prompt is required.",
    }),
});
exports.updateChatPromptValidation = joi_1.default.object({
    uuid: joi_1.default.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.guid": "UUID must be a valid UUID.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    chatPrompt: joi_1.default.string().trim().required().messages({
        "string.base": "Chat prompt must be a string.",
        "string.empty": "Chat prompt is required.",
        "any.required": "Chat prompt is required.",
    }),
});
exports.aiVoicePreviewValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    short_name: joi_1.default.string().trim().empty().required().messages({
        "string.base": "Short name must be a string.",
        "string.empty": "Short name is required.",
        "any.required": "Short name is required.",
    }),
});
exports.aiVoiceEnabledValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    uuid: joi_1.default.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    enabled: joi_1.default.boolean().strict().required().messages({
        "boolean.base": "Enabled must be a boolean.",
        "any.required": "Enabled is required.",
    }),
});
