"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.upsertIvr = void 0;
const joi_1 = __importDefault(require("joi"));
const siteObject = joi_1.default.object({
    label: joi_1.default.string().trim().required(),
    value: joi_1.default.string().guid().required(),
});
exports.upsertIvr = joi_1.default.object({
    site: joi_1.default.string()
        .required()
        .custom((value, helpers) => {
        try {
            const { error } = siteObject.validate(JSON.parse(value));
            return error ? helpers.error("any.invalid") : value;
        }
        catch (_a) {
            return helpers.error("any.invalid");
        }
    })
        .messages({
        "any.required": "Site is required.",
        "string.empty": "Site is required.",
        "any.invalid": "Site must be JSON with label and value.",
    }),
}).unknown(true);
//# sourceMappingURL=Ivr.js.map