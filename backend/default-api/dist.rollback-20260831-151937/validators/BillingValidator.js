"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BillingListValidator = void 0;
const joi_1 = __importDefault(require("joi"));
exports.BillingListValidator = joi_1.default.object({
    company_uuid: joi_1.default.string().uuid().required(),
    type: joi_1.default.string()
        .valid("TOPUP", "DID Charges", "DID_CHARGES", "TRIAL_PLAN")
        .optional(),
    page: joi_1.default.number().optional(),
    limit: joi_1.default.number().optional(),
    sort_col: joi_1.default.string().optional(),
    sort_dir: joi_1.default.string().valid("ASC", "DESC").optional(),
    filter: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().required(),
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean()).required(),
    })).optional(),
    search: joi_1.default.string().optional(),
});
