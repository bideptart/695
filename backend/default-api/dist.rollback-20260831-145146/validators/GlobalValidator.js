"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.globalSearchValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.globalSearchValidation = joi_1.default.object({
    searchText: joi_1.default.string().trim().min(2).required().messages({
        "string.base": "searchText should be a type of string",
        "string.empty": "searchText is required",
        "string.min": "Search must be at least 2 characters",
        "any.required": "searchText is required",
    }),
    limit: joi_1.default.number().integer().min(1).max(50).optional().messages({
        "number.base": "limit must be a number",
        "number.integer": "limit must be an integer",
        "number.min": "limit must be greater than or equal to 1",
        "number.max": "limit cannot be more than 50",
    }),
});
