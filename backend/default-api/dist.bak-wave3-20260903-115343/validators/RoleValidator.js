"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const joi_1 = __importDefault(require("joi"));
const roleValidator = joi_1.default.object({
    name: joi_1.default.string().required().custom((value, helpers) => {
        const restricted = ['manager', 'admin', 'member'];
        if (restricted.includes(value.toLowerCase())) {
            return helpers.message({ custom: '"{#label}" cannot be one of the restricted values (case-insensitive)' });
        }
        return value; // Validation passed
    }),
    description: joi_1.default.string().required(),
    permission: joi_1.default.string().required()
});
exports.default = roleValidator;
