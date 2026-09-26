"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkUserPermissionValidation = exports.customRoleListValidation = exports.customRoleUpsertValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.customRoleUpsertValidation = joi_1.default.object({
    uuid: joi_1.default.string().optional().messages({
        "string.base": "uuid should be a type of string",
        "string.empty": "uuid cannot be an empty field",
    }),
    role_uuid: joi_1.default.string().when('uuid', {
        is: joi_1.default.exist(),
        then: joi_1.default.string().optional(),
        otherwise: joi_1.default.string().required(),
    }).messages({
        "string.base": "role_uuid should be a type of string",
        "string.empty": "role_uuid cannot be an empty field",
        "any.required": "role_uuid is required",
    }),
    name: joi_1.default.string().required().messages({
        'string.base': 'name should be a string',
        'string.empty': 'name cannot be empty',
        'any.required': 'name is required',
    }),
    permission: joi_1.default.object().when('uuid', {
        is: joi_1.default.exist(),
        then: joi_1.default.object().optional(),
        otherwise: joi_1.default.object().required(),
    }).messages({
        'object.base': 'Permission must be a valid JSON object',
        'any.required': 'Permission is required',
    }),
    description: joi_1.default.string().when('uuid', {
        is: joi_1.default.exist(),
        then: joi_1.default.string().optional(),
        otherwise: joi_1.default.string().required(),
    }).messages({
        'string.base': 'description should be a string',
        'string.empty': 'description cannot be empty',
        'any.required': 'description is required',
    }),
});
exports.customRoleListValidation = joi_1.default.object({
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
exports.checkUserPermissionValidation = joi_1.default.object({
    user_uuid: joi_1.default.string().required().messages({
        'string.base': 'user_uuid should be a string',
        'string.empty': 'user_uuid cannot be empty',
        'any.required': 'user_uuid is required',
    }),
});
