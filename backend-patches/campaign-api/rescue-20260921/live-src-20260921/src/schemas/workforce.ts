{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.coverageValidation = exports.timeOffDecideValidation = exports.timeOffRequestValidation = exports.timeOffListValidation = exports.schedulePublishValidation = exports.scheduleSaveValidation = exports.scheduleListValidation = exports.blockValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
/* Request shapes for the workforce routes (People module stage 5). */
const DATE = joi_1.default.string().pattern(/^\d{4}-\d{2}-\d{2}$/).messages({ "string.pattern.base": "Dates are YYYY-MM-DD." });
const HHMM = joi_1.default.string().pattern(/^([01]\d|2[0-3]|24):[0-5]\d$/);
const UUID = joi_1.default.string().max(64);
exports.blockValidation = joi_1.default.object({
    start: HHMM.required(),
    end: HHMM.required(),
    code: joi_1.default.string().pattern(/^[a-z0-9_-]{1,40}$/i).required(),
    label: joi_1.default.string().max(50).allow("").optional(),
});
exports.scheduleListValidation = joi_1.default.object({
    date_from: DATE.required(),
    date_to: DATE.required(),
    user_uuids: joi_1.default.array().items(UUID).max(500).optional(),
    group_uuid: UUID.optional(),
    timezone: joi_1.default.string().max(64).optional(),
});
exports.scheduleSaveValidation = joi_1.default.object({
    timezone: joi_1.default.string().max(64).required(),
    publish: joi_1.default.boolean().optional(),
    rows: joi_1.default.array().items(joi_1.default.object({
        user_uuid: UUID.required(),
        date: DATE.required(),
        blocks: joi_1.default.array().items(exports.blockValidation).max(24).required(),
    })).min(1).max(2000).required(),
});
exports.schedulePublishValidation = joi_1.default.object({
    date_from: DATE.required(),
    date_to: DATE.required(),
    user_uuids: joi_1.default.array().items(UUID).max(500).optional(),
});
exports.timeOffListValidation = joi_1.default.object({
    status: joi_1.default.string().valid("pending", "approved", "declined").optional(),
    user_uuid: UUID.optional(),
});
exports.timeOffRequestValidation = joi_1.default.object({
    code: joi_1.default.string().pattern(/^[a-z0-9_-]{1,40}$/i).required(),
    date_from: DATE.required(),
    date_to: DATE.required(),
    note: joi_1.default.string().max(300).allow("").optional(),
    user_uuid: UUID.optional(),
});
exports.timeOffDecideValidation = joi_1.default.object({
    id: joi_1.default.string().max(64).required(),
    decision: joi_1.default.string().valid("approved", "declined").required(),
    note: joi_1.default.string().max(300).allow("").optional(),
    timezone: joi_1.default.string().max(64).optional(),
});
exports.coverageValidation = joi_1.default.object({
    date: DATE.required(),
    timezone: joi_1.default.string().max(64).required(),
    handle_seconds: joi_1.default.number().integer().min(30).max(3600).optional(),
    occupancy: joi_1.default.number().min(0.5).max(1).optional(),
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/workforce.ts?
}