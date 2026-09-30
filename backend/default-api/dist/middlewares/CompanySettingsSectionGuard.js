"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RequireCompanySectionPermission = exports.campaignTimersProblem = exports.WRAPUP_MODES = exports.CAMPAIGN_TIMER_RANGES = exports.SECTION_PERMISSION_KEYS = void 0;
const WorkdayPermissionGuard_1 = require("../middlewares/WorkdayPermissionGuard");
exports.SECTION_PERMISSION_KEYS = {
    campaign_timers: "campaign.timers.manage",
    break_reasons: "breaks.reasons.manage",
    duty_policy: "duty.lock",
};
exports.CAMPAIGN_TIMER_RANGES = {
    preview_time: { min: 10, max: 300, what: "Preview time" },
    wrapup_time: { min: 10, max: 1200, what: "Wrap-up time" },
    wait_after_call: { min: 0, max: 60, what: "Wait after a call" },
    contact_retry: { min: 5, max: 120, what: "Check for leads every" },
};
exports.WRAPUP_MODES = [
    "OPTIONAL",
    "MANDATORY",
    "MANDATORY_TIMEOUT",
    "MANDATORY_FORCED_TIMEOUT",
    "AGENT_REQUESTED",
];
/* The first thing wrong with a campaign_timers body, as a sentence; "" when
   it is fine. A key that is absent is left to the reader's default (a save
   REPLACES the section, and the screen always sends every key, but an API
   caller may not). A key that is present must be a whole number of seconds
   inside its range. */
const campaignTimersProblem = (settings) => {
    var _a;
    if (settings === undefined || settings === null)
        return "";
    if (typeof settings !== "object" || Array.isArray(settings)) {
        return "settings must be an object";
    }
    const body = settings;
    for (const [key, range] of Object.entries(exports.CAMPAIGN_TIMER_RANGES)) {
        if (!(key in body))
            continue;
        const raw = body[key];
        const n = typeof raw === "string" && raw.trim() === "" ? NaN : Number(raw);
        if (typeof raw === "boolean" || !Number.isFinite(n))
            return `${range.what} must be a number of seconds`;
        if (!Number.isInteger(n))
            return `${range.what} must be whole seconds`;
        if (n < range.min)
            return `${range.what} must be at least ${range.min} seconds`;
        if (n > range.max)
            return `${range.what} can be at most ${range.max} seconds`;
    }
    if ("wrapup_mode" in body) {
        const mode = String((_a = body.wrapup_mode) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
        if (!exports.WRAPUP_MODES.includes(mode)) {
            return `Wrap-up rule must be one of ${exports.WRAPUP_MODES.join(", ")}`;
        }
    }
    return "";
};
exports.campaignTimersProblem = campaignTimersProblem;
const RequireCompanySectionPermission = (options = {}) => {
    const workdayGuard = options.workdayGuard || ((key) => (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)(key));
    /* Built once per key at start-up, so a typo in the map fails then. */
    const guards = {};
    for (const [section, key] of Object.entries(exports.SECTION_PERMISSION_KEYS)) {
        guards[section] = workdayGuard(key);
    }
    return (req, res, next) => {
        var _a, _b, _c;
        const section = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.section) !== null && _b !== void 0 ? _b : "").trim();
        if (section === "campaign_timers") {
            const problem = (0, exports.campaignTimersProblem)((_c = req.body) === null || _c === void 0 ? void 0 : _c.settings);
            if (problem) {
                return res.status(422).json({ success: false, message: problem, section });
            }
        }
        const guard = guards[section];
        if (!guard)
            return next();
        return guard(req, res, next);
    };
};
exports.RequireCompanySectionPermission = RequireCompanySectionPermission;
exports.default = exports.RequireCompanySectionPermission;
