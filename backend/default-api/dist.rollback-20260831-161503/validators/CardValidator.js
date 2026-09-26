"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCardValidation = exports.setCardDefaultValidation = exports.addCardValidation = exports.cardListValidation = exports.changePasswordValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.changePasswordValidation = joi_1.default.object({
    old_password: joi_1.default.string().required().messages({
        'any.required': 'Old password is required',
    }),
    new_password: joi_1.default.string().min(6).required().messages({
        'string.min': 'New password must be at least 6 characters long',
        'any.required': 'New password is required',
    }),
    confirm_password: joi_1.default.string().valid(joi_1.default.ref('new_password')).required().messages({
        'any.only': 'Confirm password must match new password',
        'any.required': 'Confirm password is required',
    }),
});
exports.cardListValidation = joi_1.default.object({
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
    sort_col: joi_1.default.string().optional().allow('').messages({
        "string.base": "sort_col should be of type string",
        "string.empty": "sort_col can not be empty",
        "any.required": "sort_col is required",
    }),
    sort_dir: joi_1.default.string().optional().allow('').messages({
        "string.base": "sort_dir is required",
        "string.empty": "sort_dir is required",
        "any.required": "sort_dir is required",
    })
});
exports.addCardValidation = joi_1.default.object({
    payment_method_id: joi_1.default.string().trim().required().messages({
        "string.base": "payment_method_id should be of type string",
        "string.empty": "payment_method_id can not be empty",
        "any.required": "payment_method_id is required",
    }),
    set_as_default: joi_1.default.boolean().optional().messages({
        "boolean.base": "set_as_default should be of type boolean",
    }),
});
exports.setCardDefaultValidation = joi_1.default.object({
    card_id: joi_1.default.string().required().messages({
        "string.base": "card_id should be of type string",
        "string.empty": "card_id can not be empty",
        "any.required": "card_id is required",
    }),
});
exports.deleteCardValidation = joi_1.default.object({
    card_id: joi_1.default.string().required().messages({
        "string.base": "card_id should be of type string",
        "string.empty": "card_id can not be empty",
        "any.required": "card_id is required",
    })
});
// site_uuid: Joi.string().required(),
//   queue_name: Joi.string().required(),
//   queue_extension: Joi.string().required(),
//   script_data: Joi.string().allow('').optional(),
//   members: Joi.array().items(Joi.object().unknown(true)).required(),
//   manager: Joi.object().unknown(true).required(),
//   settings: Joi.object().unknown(true).required(),
//   greetings: Joi.object().unknown(true).required(),
// phone: Joi.string().optional().allow('').messages({
//     "string.base": "File name is required",
//     "string.empty": "File name is required",
//     "any.required": "File name is required",
// })
