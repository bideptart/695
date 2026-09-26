"use strict";
/* The company settings endpoints.
 *
 *   POST user/company-settings/list      everyone signed in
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompanySettingsController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const CompanySettingsRepository_1 = require("../repositories/CompanySettingsRepository");
const companySettingsSections_1 = require("../helpers/companySettingsSections");
const companyRuleFlags_1 = require("../helpers/companyRuleFlags");
const isAdmin = (roles) => String(roles || "").trim().toUpperCase() === "ADMIN";
class CompanySettingsController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const result = await CompanySettingsRepository_1.CompanySettingsRepository.list(globalReq.tenantDbName);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success", result } }));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.get = async (request, response) => {
            var _a;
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
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success", result: row } }));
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
            try {
                const globalReq = request;
                const { section, limit } = request.body || {};
                if (!(0, companySettingsSections_1.isValidSectionName)(section)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Invalid section name", 400);
                }
                const rows = await CompanySettingsRepository_1.CompanySettingsRepository.history(globalReq.tenantDbName, section, limit);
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
                            settings: effective.settings,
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