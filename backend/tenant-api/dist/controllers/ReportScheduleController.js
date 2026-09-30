"use strict";
/* The scheduled report endpoints.
 *
 *   POST report/schedules/list      everyone signed in
 *   POST report/schedules/get       everyone signed in    { uuid }
 *   POST report/schedules/create    ADMIN only            { name, report_type, ... }
 *   POST report/schedules/update    ADMIN only            { uuid, ... }
 *   POST report/schedules/toggle    ADMIN only            { uuid, enabled, next_run_at }
 *   POST report/schedules/delete    ADMIN only            { uuid }
 *   POST report/schedules/run-now   ADMIN only            { uuid }
 *
 * Responses use this service's usual envelope, `{ success, data: { message,
 * result } }`, and a refusal carries its reason in `error.message`.
 *
 * WHO MAY WRITE
 *
 * The same rule as company settings: TenantAuthMiddleware copies the caller's
 * role string from the `X-User-role` header default-api sends, and ADMIN is the
 * only role that manages the company. Anyone signed in may read the list, since
 * a schedule is not a secret and a manager needs to see whether the report they
 * are waiting for is set up at all.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportScheduleController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const ReportScheduleRepository_1 = require("../repositories/ReportScheduleRepository");
const isAdmin = (roles) => String(roles || "").trim().toUpperCase() === "ADMIN";
class ReportScheduleController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                return this.ok(response, await ReportScheduleRepository_1.ReportScheduleRepository.list(globalReq.tenantDbName));
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.get = async (request, response) => {
            try {
                const globalReq = request;
                const row = await ReportScheduleRepository_1.ReportScheduleRepository.get(globalReq.tenantDbName, this.requireUuid(request));
                if (!row)
                    throw new ReportScheduleRepository_1.ReportScheduleError("That schedule no longer exists", 404);
                return this.ok(response, row);
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.create = async (request, response) => {
            var _a, _b;
            try {
                const globalReq = this.requireAdmin(request);
                const row = await ReportScheduleRepository_1.ReportScheduleRepository.create(globalReq.tenantDbName, request.body || {}, {
                    uuid: (_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid,
                    /* default-api knows the caller's name; this service only sees
                       identifiers, so it takes the name from the body. */
                    name: String(((_b = request.body) === null || _b === void 0 ? void 0 : _b.created_by_name) || "").trim() || undefined,
                });
                return this.ok(response, row);
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.update = async (request, response) => {
            try {
                const globalReq = this.requireAdmin(request);
                const row = await ReportScheduleRepository_1.ReportScheduleRepository.update(globalReq.tenantDbName, this.requireUuid(request), request.body || {});
                return this.ok(response, row);
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.toggle = async (request, response) => {
            var _a, _b, _c;
            try {
                const globalReq = this.requireAdmin(request);
                const row = await ReportScheduleRepository_1.ReportScheduleRepository.setEnabled(globalReq.tenantDbName, this.requireUuid(request), Boolean((_a = request.body) === null || _a === void 0 ? void 0 : _a.enabled), (_c = (_b = request.body) === null || _b === void 0 ? void 0 : _b.next_run_at) !== null && _c !== void 0 ? _c : null);
                return this.ok(response, row);
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.remove = async (request, response) => {
            try {
                const globalReq = this.requireAdmin(request);
                await ReportScheduleRepository_1.ReportScheduleRepository.remove(globalReq.tenantDbName, this.requireUuid(request));
                return this.ok(response, { deleted: true });
            }
            catch (error) {
                this.fail(error, response);
            }
        };
        this.runNow = async (request, response) => {
            try {
                const globalReq = this.requireAdmin(request);
                const row = await ReportScheduleRepository_1.ReportScheduleRepository.runNow(globalReq.tenantDbName, this.requireUuid(request));
                return this.ok(response, row);
            }
            catch (error) {
                this.fail(error, response);
            }
        };
    }
    fail(error, response) {
        if (error instanceof ReportScheduleRepository_1.ReportScheduleError) {
            response
                .status(error.status)
                .send(new ResponseModel_1.ResponseModel({ success: false, error: { message: error.message } }));
            return;
        }
        if (!super.isNull(error === null || error === void 0 ? void 0 : error.status)) {
            super.handleError(error, error, response);
        }
        else {
            super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
        }
    }
    requireAdmin(request) {
        var _a;
        const globalReq = request;
        if (!isAdmin((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.roles)) {
            throw new ReportScheduleRepository_1.ReportScheduleError("Only an administrator can change scheduled reports", 403);
        }
        return globalReq;
    }
    requireUuid(request) {
        var _a;
        const uuid = String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
        if (!uuid)
            throw new ReportScheduleRepository_1.ReportScheduleError("Which schedule?");
        return uuid;
    }
    ok(response, result) {
        return response
            .status(200)
            .send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success", result } }));
    }
}
exports.ReportScheduleController = ReportScheduleController;
//# sourceMappingURL=ReportScheduleController.js.map