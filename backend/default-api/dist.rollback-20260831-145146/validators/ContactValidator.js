"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.userPhoneInfo = void 0;
const joi_1 = __importDefault(require("joi"));
exports.userPhoneInfo = joi_1.default.object({
    ext: joi_1.default.string().optional().allow('').messages({
        'string.base': 'Ext must be a string'
    }),
    phone: joi_1.default.string().optional().allow('').messages({
        'string.base': 'Phone must be a string'
    })
});
