"use strict";
/* The company settings endpoints.
 *
 *   POST user/company-settings/list      everyone signed in    (desk_phones.admin_password admin-only)
 *   POST user/company-settings/get       everyone signed in    { section }
 *   POST user/company-settings/save      ADMIN only            { section, settings, version? }
 *   POST user/company-settings/history   everyone signed in    { section, limit? }
 *   POST user/company-settings/policy    everyone signed in    (the folded rules, for
 *                                                               the user update path)
 *
 * Responses use the same envelope as the rest of this service:
 * `{ success, data: { message, result } }`. A refused save carries the reason in
 * `error.message` and, for a version conflict, the current row in `error.current`.
 *
 * WHO MAY SAVE
 *
 * TenantAuthMiddleware puts the caller's role string on `request.user.roles`, copied
 * from the `X-User-role` header default-api sends. The only role that manages the
 * company is ADMIN; the string comparison is what every other authorisation check in
 * this service does (see DepartmentRepository), so it is what this one does too.
 */
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompanySettingsController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const CompanySettingsRepository_1 = require("../repositories/CompanySettingsRepository");
const companySettingsSections_1 = require("../helpers/companySettingsSections");
const companyRuleFlags_1 = require("../helpers/companyRuleFlags");
const isAdmin = (roles) => String(roles || "").trim().toUpperCase() === "ADMIN";
/* WHAT A NON-ADMIN MAY READ
 *
 * Every signed-in person reads the company record: the idle timeout, the duty
 * policy, break reasons and campaign timers are all read by the agent's own
 * screens. One value in it is a credential, not a setting: `desk_phones.admin_password`
 * is the password provisioned onto every handset's admin page. Only an admin can
 * change it, so only an admin gets to read it. Everyone else sees whether one is set.
 */
const REDACTED_SECTION = "desk_phones";
const REDACTED_KEY = "admin_password";
const redactSettings = (section, settings) => {
    if (section !== REDACTED_SECTION)
        return settings;
    const value = typeof settings === "string" ? safeParse(settings) : settings;
    if (!value || typeof value !== "object" || Array.isArray(value))
        return settings;
    const _a = value, _b = REDACTED_KEY, secret = _a[_b], rest = __rest(_a, [typeof _b === "symbol" ? _b : _b + ""]);
    return Object.assign(Object.assign({}, rest), { admin_password_set: typeof secret === "string" && secret.length > 0 });
};
const safeParse = (value) => {
    try {
        return JSON.parse(value);
    }
    catch (error) {
        return value;
    }
};
const redactRow = (row) => (Object.assign(Object.assign({}, row), { settings: redactSettings(row.section, row.settings) }));
/* The folded shape keeps each section under its own top-level key. */
const redactFolded = (settings) => {
    if (!settings || typeof settings !== "object" || !(REDACTED_SECTION in settings))
        return settings;
    return Object.assign(Object.assign({}, settings), { [REDACTED_SECTION]: redactSettings(REDACTED_SECTION, settings[REDACTED_SECTION]) });
};
class CompanySettingsController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const result = await CompanySettingsRepository_1.CompanySettingsRepository.list(globalReq.tenantDbName);
                if (!isAdmin((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.roles)) {
                    Object.keys(result.sections || {}).forEach((section) => {
                        result.sections[section] = redactRow(result.sections[section]);
                    });
                }
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success", result } }));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.get = async (request, response) => {
            var _a, _b;
            try {
                const globalReq = request;
                const section = (_a = request.body) === null || _a === void 0 ? void 0 : _a.section;
                if (!(0, companySettingsSections_1.isValidSectionName)(section)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Invalid section name", 400);
                }
                const row = await CompanySettingsRepository_1.CompanySettingsRepository.get(globalReq.tenantDbName, section);
                if (!row) {
                    throw new CompanySettingsRepository_1.CompanySettingsError(`No settings saved for section "${section}"`, 404);
                }
                const result = isAdmin((_b = globalReq.user) === null || _b === void 0 ? void 0 : _b.roles) ? row : redactRow(row);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success", result } }));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.save = async (request, response) => {
            try {
                const globalReq = request;
                const user = globalReq.user;
                if (!isAdmin(user === null || user === void 0 ? void 0 : user.roles)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Only an admin can change company settings", 403);
                }
                const { section, settings, version } = request.body || {};
                if (!(0, companySettingsSections_1.isValidSectionName)(section)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Invalid section name", 400);
                }
                /* default-api sends the caller's display name in X-User-name; it is
                   "undefined undefined" when the auth record has no names, which is not a
                   name worth keeping. */
                const rawName = String(request.headers["x-user-name"] || "").trim();
                const name = rawName && !/undefined/.test(rawName) ? rawName : null;
                const expectedVersion = version === undefined || version === null || version === "" ? null : Number(version);
                const row = await CompanySettingsRepository_1.CompanySettingsRepository.save(globalReq.tenantDbName, section, settings, { uuid: (user === null || user === void 0 ? void 0 : user.userUuid) || null, name }, expectedVersion);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Saved", result: row } }));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.history = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const { section, limit } = request.body || {};
                if (!(0, companySettingsSections_1.isValidSectionName)(section)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Invalid section name", 400);
                }
                const stored = await CompanySettingsRepository_1.CompanySettingsRepository.history(globalReq.tenantDbName, section, limit);
                const rows = isAdmin((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.roles) ? stored : stored.map(redactRow);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success", result: { section, rows } } }));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        /**
         * The folded company rules plus a per-rule flag summary, so another service
         * can seed or lock a person's settings without reading the tenant database
         * itself. Never fails on a missing record: that is "no rules".
         */
        this.policy = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const effective = await CompanySettingsRepository_1.CompanySettingsRepository.effective(globalReq.tenantDbName);
                const rules = {};
                companyRuleFlags_1.RULE_FIELDS.forEach((field) => {
                    rules[field] = effective.source === "none" ? { apply: false, locked: false, isLegacy: false } : (0, companyRuleFlags_1.readRuleFlags)(effective.settings, field);
                });
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result: {
                            source: effective.source,
                            settings: isAdmin((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.roles)
                                ? effective.settings
                                : redactFolded(effective.settings),
                            greetings: effective.greetings,
                            rules,
                        },
                    },
                }));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
    }
    fail(error, response) {
        var _a;
        if (error instanceof CompanySettingsRepository_1.CompanySettingsError) {
            response.status(error.status).send(new ResponseModel_1.ResponseModel({
                success: false,
                error: Object.assign({ message: error.message, current: (_a = error.current) !== null && _a !== void 0 ? _a : undefined }, (error.detail ? { detail: error.detail } : {})),
            }));
            return;
        }
        if (!super.isNull(error === null || error === void 0 ? void 0 : error.status)) {
            super.handleError(error, error, response);
        }
        else {
            super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
        }
    }
}
exports.CompanySettingsController = CompanySettingsController;
//# sourceMappingURL=CompanySettingsController.js.map