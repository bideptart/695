"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.memberListvalidator = void 0;
const joi_1 = __importDefault(require("joi"));
exports.memberListvalidator = joi_1.default.object({
    company_uuid: joi_1.default.string().uuid().required(),
    page: joi_1.default.number().optional(),
    limit: joi_1.default.number().optional(),
    sort_col: joi_1.default.string().optional(),
    sort_dir: joi_1.default.string().valid("ASC", "DESC").optional(),
    search: joi_1.default.string().optional(),
    filter: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().required(),
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean(), joi_1.default.object({
            from: joi_1.default.string().required(),
            to: joi_1.default.string().required()
        })).required(),
        filter_type: joi_1.default.string().optional()
    })).optional()
});
