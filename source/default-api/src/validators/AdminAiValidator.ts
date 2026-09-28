import Joi from "joi";
import { commonValidationList } from "./CommonValidator";

export const activeAgentsListValidation = commonValidationList;
export const aiVoiceListValidation = commonValidationList;

export const updateWelcomeGreetingValidation = Joi.object({
    uuid: Joi.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.guid": "UUID must be a valid UUID.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    welcome_greeting: Joi.string().trim().required().messages({
        "string.base": "Welcome greeting must be a string.",
        "string.empty": "Welcome greeting is required.",
        "any.required": "Welcome greeting is required.",
    }),
});

export const updateVoicePromptValidation = Joi.object({
    uuid: Joi.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.guid": "UUID must be a valid UUID.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    voicePrompt: Joi.string().trim().required().messages({
        "string.base": "Voice prompt must be a string.",
        "string.empty": "Voice prompt is required.",
        "any.required": "Voice prompt is required.",
    }),
});

export const updateChatPromptValidation = Joi.object({
    uuid: Joi.string().uuid().required().messages({
        "string.base": "UUID must be a string.",
        "string.guid": "UUID must be a valid UUID.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    chatPrompt: Joi.string().trim().required().messages({
        "string.base": "Chat prompt must be a string.",
        "string.empty": "Chat prompt is required.",
        "any.required": "Chat prompt is required.",
    }),
});

export const aiVoicePreviewValidation = Joi.object().options({ abortEarly: false }).keys({
  short_name: Joi.string().trim().empty().required().messages({
    "string.base": "Short name must be a string.",
    "string.empty": "Short name is required.",
    "any.required": "Short name is required.",
  }),
});

export const aiVoiceEnabledValidation = Joi.object().options({ abortEarly: false }).keys({
  uuid: Joi.string().uuid().required().messages({
    "string.base": "UUID must be a string.",
    "string.empty": "UUID is required.",
    "any.required": "UUID is required.",
  }),
  enabled: Joi.boolean().strict().required().messages({
    "boolean.base": "Enabled must be a boolean.",
    "any.required": "Enabled is required.",
  }),
});
