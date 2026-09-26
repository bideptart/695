"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteFile = exports.uploadUrl = void 0;
const joi_1 = __importDefault(require("joi"));
exports.uploadUrl = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "UUID is required",
        "string.empty": "UUID is required",
        "any.required": "UUID is required",
    }),
    type: joi_1.default.string().empty().required().valid('profile', 'recording').trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Invalid type.",
    }),
    file_name: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "File name is required",
        "string.empty": "File name is required",
        "any.required": "File name is required",
    }),
});
exports.deleteFile = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "UUID is required",
        "string.empty": "UUID is required",
        "any.required": "UUID is required",
    }),
    type: joi_1.default.string().empty().required().valid('profile', 'recording').trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Invalid type.",
    }),
    file_name: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "File name is required",
        "string.empty": "File name is required",
        "any.required": "File name is required",
    }),
});
