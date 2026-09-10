"""Stage B (campaign timers): who may save the agent-workday company sections,
and what campaign_timers may hold, on the gateway.

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/middlewares/CompanySettingsSectionGuard.js       written whole (new file)
    dist/routers/TenantRouter/tenantCompanySettings.js    the /save route line gains
                                                          RequireCompanySectionPermission()
                                                          after the phone-system box, plus
                                                          one require

Source of truth: default-api src/middlewares/CompanySettingsSectionGuard.ts and
src/routers/TenantRouter/tenantCompanySettings.ts (shared checkout
/root/UCAAS/mcm-repos/default-api); the JS below is what tsc (target es6,
commonjs) emits for them with tsc-alias's relative requires.

What it does on the live route POST /api/tenant/user/company-settings/save:
  section campaign_timers -> body range-checked (422), then campaign.timers.manage
  section break_reasons   -> breaks.reasons.manage
  section duty_policy     -> duty.lock
  any other section       -> unchanged (phone_system_action.action.edit only)
The permission decision is the live WorkdayPermissionGuard's (resolved system
role, tree box, never wider than the built-in column): ADMIN passes, MANAGER /
SUB-ADMIN / AGENT get 403 with the key named. Needs only
dist/middlewares/WorkdayPermissionGuard.js, live since 9 Sep (patch_workday_permission_guard.py).

Usage:  cd /var/www/prod/default-api && python3 patch_company_settings_section_guard.py [--check] [ROOT]
Idempotent: a second run reports "already applied" for both files.
Proved on copies of the live files (md5 cc3f3edf route, 070f1d63 guard) on 10 Sep 2026.
"""
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv

GUARD_FILE = ROOT / "dist/middlewares/CompanySettingsSectionGuard.js"
ROUTE_FILE = ROOT / "dist/routers/TenantRouter/tenantCompanySettings.js"
LIVE_GUARD = ROOT / "dist/middlewares/WorkdayPermissionGuard.js"

GUARD_JS = '''"use strict";
/* Who may save WHICH company-settings section, and what a timer section may hold.
 *
 *   tenantCompanySettingsRoute.post("/user/company-settings/save", auth,
 *       RequirePermission("phone_system_action.action.edit"),
 *       RequireCompanySectionPermission(),
 *       catchErrors(save));
 *
 * The phone-system edit box says "may change company settings at all"; three
 * sections are the agent-workday's and carry their own key from the Roles
 * screen's "Agent workday" group, decided by the same guard the duty routes
 * use (WorkdayPermissionGuard: resolved system role, tree box, never wider
 * than the built-in column):
 *
 *   campaign_timers  campaign.timers.manage   the four preview-dialer timers
 *   break_reasons    breaks.reasons.manage    the company's break reasons + limits
 *   duty_policy      duty.lock                the lock on agents' own duty
 *
 * Any other section passes through to the phone-system rule alone, as before.
 *
 * VALIDATION. tenant-api stores a section as it arrives; every READER clamps
 * campaign_timers into range, so a stored 9999 never ran a 9999-second
 * preview - but it was stored, and the next reader had to guess. The gateway
 * is the one place every save passes, so the campaign_timers body is checked
 * here and refused with 422 outside the decided ranges (preview 10-300,
 * wrap-up 10-1200, wait after a call 0-60, check for leads 5-120, the five
 * wrap-up rules). Same numbers as campaign-api src/schemas/campaignTimers.ts
 * and the website's src/lib/campaign-timers.ts; change all three or none. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RequireCompanySectionPermission = exports.campaignTimersProblem = exports.WRAPUP_MODES = exports.CAMPAIGN_TIMER_RANGES = exports.SECTION_PERMISSION_KEYS = void 0;
const WorkdayPermissionGuard_1 = require("./WorkdayPermissionGuard");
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
        var _a;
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
'''

REQUIRE_ANCHOR = 'const PermissionGuard_1 = require("../../middlewares/PermissionGuard");\n'
REQUIRE_LINE = 'const CompanySettingsSectionGuard_1 = require("../../middlewares/CompanySettingsSectionGuard");\n'
OLD_SAVE = 'tenantCompanySettingsRoute.post("/user/company-settings/save", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.edit"), (0, responseHelper_1.catchErrors)(save));\n'
NEW_SAVE = 'tenantCompanySettingsRoute.post("/user/company-settings/save", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.edit"), (0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(), (0, responseHelper_1.catchErrors)(save));\n'


def write_whole(path, content, label):
    if path.exists() and path.read_text(encoding="utf-8") == content:
        print(f"{path}: already applied")
        return
    if CHECK:
        print(f"{path}: would write {label}")
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    print(f"{path}: written")


def patch_router(path):
    src = path.read_text(encoding="utf-8")
    if NEW_SAVE in src and REQUIRE_LINE in src:
        print(f"{path}: already applied")
        return
    for anchor, name in ((REQUIRE_ANCHOR, "require anchor"), (OLD_SAVE, "/user/company-settings/save line")):
        if src.count(anchor) != 1:
            raise SystemExit(f"{path}: {name} matched {src.count(anchor)} times, expected 1")
    if CHECK:
        print(f"{path}: would apply")
        return
    out = src.replace(REQUIRE_ANCHOR, REQUIRE_ANCHOR + REQUIRE_LINE).replace(OLD_SAVE, NEW_SAVE)
    path.write_text(out, encoding="utf-8")
    print(f"{path}: applied")


if not LIVE_GUARD.exists():
    raise SystemExit(f"{LIVE_GUARD}: missing - apply patch_workday_permission_guard.py first")
write_whole(GUARD_FILE, GUARD_JS, "middlewares/CompanySettingsSectionGuard.js")
patch_router(ROUTE_FILE)
