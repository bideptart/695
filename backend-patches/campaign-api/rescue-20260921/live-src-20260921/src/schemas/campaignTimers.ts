{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.campaignTimerRules = exports.TIMER_DEFAULTS = exports.TIMER_RANGES = exports.WRAPUP_MODES = void 0;
/* The preview-dialer timers a campaign carries: one place for the defaults
 * and the ranges the API refuses outside of.
 *
 * The website mirrors these numbers in src/lib/campaign-timers.ts so the form
 * can refuse a value before the round trip. Change a number here AND there,
 * never one alone. contact_retry is company-only (a company-settings section,
 * never a campaign field) and so has no Joi rule here.
 */
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
exports.WRAPUP_MODES = [
    "OPTIONAL",
    "MANDATORY",
    "MANDATORY_TIMEOUT",
    "MANDATORY_FORCED_TIMEOUT",
    "AGENT_REQUESTED",
];
exports.TIMER_RANGES = {
    preview_time: { min: 10, max: 300 },
    wrapup_time: { min: 10, max: 1200 },
    wait_after_call: { min: 0, max: 60 },
};
exports.TIMER_DEFAULTS = {
    preview_time: 30,
    wrapup_time: 30,
    wrapup_mode: "MANDATORY_TIMEOUT",
};
const seconds = (key, what) => {
    const { min, max } = exports.TIMER_RANGES[key];
    return joi_1.default.number().integer().min(min).max(max).messages({
        "number.base": `${what} must be a number of seconds`,
        "number.integer": `${what} must be whole seconds`,
        "number.min": `${what} must be at least ${min} seconds`,
        "number.max": `${what} can be at most ${max} seconds`,
    });
};
/* preview_time and wrapup_time keep their defaults: a campaign has always had
   them. wait_after_call deliberately has NO default: a campaign saved by a
   client that does not send it stores nothing, and the dialer then reads the
   company's default. Defaulting it here would freeze one number into every
   older campaign the moment it was next saved. */
exports.campaignTimerRules = {
    preview_time: seconds("preview_time", "Preview time").default(exports.TIMER_DEFAULTS.preview_time),
    wrapup_time: seconds("wrapup_time", "Wrap-up time").default(exports.TIMER_DEFAULTS.wrapup_time),
    wrapup_mode: joi_1.default.string().valid(...exports.WRAPUP_MODES).default(exports.TIMER_DEFAULTS.wrapup_mode),
    wait_after_call: seconds("wait_after_call", "Wait after a call").optional(),
    contact_retry: joi_1.default.any().forbidden().messages({
        "any.unknown": "contact_retry (check for leads every) is set for the whole company, not per campaign",
    }),
};


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/campaignTimers.ts?
}