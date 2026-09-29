{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.agentDayValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
/* Agent-day reports. Dates are calendar days in `timezone` (the browser's, or
   the company's when the scheduled-report cron asks). The cron sends
   from_date / to_date, so both spellings are accepted. */
const day = joi_1.default.string().max(40).allow("", null);
exports.agentDayValidation = joi_1.default.object({
    date_from: day,
    date_to: day,
    from_date: day,
    to_date: day,
    timezone: joi_1.default.string().max(64).allow("", null),
    user_uuids: joi_1.default.array().items(joi_1.default.string().trim()).max(1000).optional(),
    queue_uuid: joi_1.default.string().trim().allow("", null),
    campaign_id: joi_1.default.string().trim().allow("", null),
    /* reason_id (or name) -> allowed minutes, for "over allowance". */
    allowances: joi_1.default.object().pattern(joi_1.default.string(), joi_1.default.number().min(0).max(1440)).optional(),
    /* Flat rows (breaks as text) for a CSV. */
    flat: joi_1.default.boolean().optional(),
    userDetail: joi_1.default.object().unknown(true).optional(),
}).unknown(true);


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/AgentDay.ts?
}