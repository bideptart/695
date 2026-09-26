"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalPushNotificationValidation = exports.pushNotification = exports.integrateSocialMediaChannelValidation = exports.sendSmsOtpValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.sendSmsOtpValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    phone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Phone is required",
        "string.empty": "Phone is required",
        "any.required": "Phone is required",
    }),
    country: joi_1.default.string().allow(null, "").optional().trim(true).messages({
        "string.base": "Country should be a string",
    }),
    device_id: joi_1.default.string().allow(null, "").optional().messages({
        "string.base": "device_id should be of type string",
    }),
});
exports.integrateSocialMediaChannelValidation = joi_1.default.object()
    .options({ abortEarly: false }) // Show all validation errors at once
    .keys({
    type: joi_1.default.string().valid("facebook", "instagram", "whatsapp", "telegram").required().messages({
        "any.only": "Type must be either 'facebook', 'instagram', 'whatsapp' or 'telegram'.",
        "string.empty": "Type is required.",
        "any.required": "Type is required.",
    }),
    username: joi_1.default.string().empty().required().messages({
        "string.base": "username is a required field.",
        "string.empty": "username is a required field.",
        "any.required": "username is a required field."
    }),
    token: joi_1.default.string().empty().required().messages({
        "string.base": "token is a required field.",
        "string.empty": "token is a required field.",
        "any.required": "token is a required field."
    }),
    channel_members: joi_1.default.array().min(1).required().messages({
        "array.base": "Channel members is a required field.",
        "array.min": "At least one channel member is required.",
        "any.required": "Channel members is a required field."
    }),
});
exports.pushNotification = joi_1.default.object().options({ abortEarly: false }).keys({
    domain: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Domain is required",
        "string.empty": "Domain is required",
        "any.required": "Domain is required",
    }),
    extension: joi_1.default.string().empty().required().min(4).trim(true).messages({
        "string.base": "Extension is required",
        "string.empty": "Extension is required",
        "string.min": "Extension must be at least 4 characters",
        "any.required": "Extension is required",
    }),
    type: joi_1.default.string().empty().required().valid("Audio", "Video").trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Type must be one of [Audio, Video]",
    }),
    callerId: joi_1.default.string().empty().required().min(4).max(15).trim(true).messages({
        "string.base": "Caller ID is required",
        "string.empty": "Caller ID is required",
        "string.min": "Caller ID must be at least 4 characters",
        "string.max": "Caller ID must not exceed 15 characters",
        "any.required": "Caller ID is required",
    }),
});
exports.normalPushNotificationValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    domain: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Domain is required",
        "string.empty": "Domain is required",
        "any.required": "Domain is required",
    }),
    extension: joi_1.default.string().empty().required().min(4).trim(true).messages({
        "string.base": "Extension is required",
        "string.empty": "Extension is required",
        "string.min": "Extension must be at least 4 characters",
        "any.required": "Extension is required",
    }),
    source: joi_1.default.string().allow(null, ""),
    type: joi_1.default.string().allow(null, ""),
    title: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Title is required",
        "string.empty": "Title is required",
        "any.required": "Title is required",
    }),
    body: joi_1.default.string().allow(null, ""),
    chatId: joi_1.default.string().allow(null, ""),
});
