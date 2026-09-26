"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteOmniChannelValidation = exports.getWhatsAppMessageTemplatesValidation = exports.updateOmniChannelStatusValidation = exports.facebookCallbackQueryValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.facebookCallbackQueryValidation = joi_1.default.object({
    code: joi_1.default.string().trim().required().messages({
        "string.base": "code should be of type string",
        "string.empty": "code can not be empty",
        "any.required": "code is required",
    }),
    state: joi_1.default.string().trim().required().messages({
        "string.base": "state should be of type string",
        "string.empty": "state can not be empty",
        "any.required": "state is required",
    })
}).unknown(true);
exports.updateOmniChannelStatusValidation = joi_1.default.object({
    uuid: joi_1.default.string().trim().uuid().required().messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.guid": "uuid must be a valid UUID",
        "any.required": "uuid is required",
    }),
    status: joi_1.default.number().integer().valid(0, 1).optional().messages({
        "number.base": "status should be a number",
        "number.integer": "status should be an integer",
        "any.only": "status must be 0 or 1",
    }),
});
exports.getWhatsAppMessageTemplatesValidation = joi_1.default.object({
    whats_app_template_id: joi_1.default.string().trim().required().messages({
        "string.empty": "whats_app_template_id can not be empty",
        "any.required": "whats_app_template_id is required",
    }),
}).unknown(false);
exports.deleteOmniChannelValidation = joi_1.default.object({
    uuid: joi_1.default.string().trim().uuid().required().messages({
        "string.base": "UUID should be of type string",
        "string.empty": "UUID can not be empty",
        "string.guid": "UUID must be a valid UUID",
        "any.required": "UUID is required",
    }),
});
