"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.releasedNumberListingValidator = exports.actionDidValidator = exports.didUnassignedValidator = exports.didProofTypesValidation = exports.forwardingValidator = exports.assignValidator = exports.addDidValidator = exports.didUploadValidator = exports.listValidator = void 0;
const joi_1 = __importDefault(require("joi"));
exports.listValidator = joi_1.default.object({
    area: joi_1.default.string().optional(), // `area` is optional
    type: joi_1.default.string().valid('N', 'L', 'T').required(),
});
exports.didUploadValidator = joi_1.default.object({
    file: joi_1.default.any().required().custom((value, helpers) => {
        if (!value || !value.originalname) {
            return helpers.error("any.required");
        }
        return value;
    }),
    company_uuid: joi_1.default.string().required(),
});
exports.addDidValidator = joi_1.default.object({
    did_number: joi_1.default.string().required(),
    did_name: joi_1.default.string().required(),
    did_country: joi_1.default.string().required(),
    did_city: joi_1.default.string().required(),
    did_state: joi_1.default.string().required(),
    did_type: joi_1.default.string().valid("L", "N", "T", "M").required(),
    monthly_cost: joi_1.default.number().required(),
    company_uuid: joi_1.default.string().required(),
});
exports.assignValidator = joi_1.default.object({
    id: joi_1.default.string().required(),
    user_uuid: joi_1.default.string().required(),
    country: joi_1.default.string().required(),
    city: joi_1.default.string().required(),
    extension: joi_1.default.number().required().min(1000).max(9999),
    name: joi_1.default.string().required(),
    state: joi_1.default.string().optional(),
});
exports.forwardingValidator = joi_1.default.object({
    uuid: joi_1.default.string().required(),
    forward_call_actions: joi_1.default.object().required()
});
exports.didProofTypesValidation = joi_1.default.object({
    type: joi_1.default.string()
        .valid("address", "personal", "business")
        .required()
        .messages({
        "any.required": "The type field is required.",
        "any.only": "The type must be address, personal, or business.",
        "string.base": "The type must be a valid string."
    })
});
exports.didUnassignedValidator = joi_1.default.object({
    company_uuid: joi_1.default.string().required()
});
exports.actionDidValidator = joi_1.default.object({
    action: joi_1.default.string().valid('renew', 'activate', 'deactivate').required(),
    company_uuid: joi_1.default.string().required()
});
exports.releasedNumberListingValidator = joi_1.default.object({
    company_uuid: joi_1.default.string().required(),
    limit: joi_1.default.number().integer().min(1).optional(),
    page: joi_1.default.number().integer().min(1).optional(),
    search: joi_1.default.string().allow("", null).optional(),
    sort_col: joi_1.default.string().optional(),
    sort_dir: joi_1.default.string().valid("ASC", "DESC", "asc", "desc").optional(),
});
