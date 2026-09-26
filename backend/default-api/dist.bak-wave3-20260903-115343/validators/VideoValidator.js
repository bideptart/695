"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashDecodeUserInfoValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.hashDecodeUserInfoValidation = joi_1.default.object({
    hash: joi_1.default.string().required().messages({
        "string.base": "Hash should be of type string",
        "string.empty": "Hash can not be empty",
        "any.required": "Hash is required",
    })
});
