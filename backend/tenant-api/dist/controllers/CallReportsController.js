"use strict";
/* MCM_TENANT_REPORTS_V1 - the Analytics call reports (helpers/callReports.js).
 *
 *   GET  /api/v1/report/capabilities          which of these reports this server has
 *   POST /api/v1/report/calls/summary          KPIs, buckets, hour-by-day grid, outcomes
 *   POST /api/v1/report/calls/repeat-callers   numbers that called more than once
 *   POST /api/v1/report/calls/dids             per company number
 *   POST /api/v1/report/calls/quality          MOS, bands, by direction / office, worst calls
 *   POST /api/v1/report/calls/cost             charges, by day / number / office
 *   POST /api/v1/report/calls/users            per person
 *   POST /api/v1/report/calls/list             MCM_TENANT_REPORTS_V2: the calls summary counts, one row
 *                                              per call, paged ({ page, limit, sort, direction, search })
 *   POST /api/v1/report/calls/rings            MCM_TENANT_REPORTS_V4: rings offered / answered / not answered
 *                                              per person and route (helpers/callReports.js rings)
 *   POST /api/v1/coaching/notes/{list,create,update,delete}   MCM_TENANT_REPORTS_V4 (helpers/coachingNotes.js)
 *
 * Body: { from, to, tz, interval?, queue_uuids?, user_uuids?, permission? }.
 * The answer is in the usual envelope: { success, data: { message, result } }.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CallReportsController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const callReports_1 = require("../helpers/callReports");
const coachingNotes_1 = require("../helpers/coachingNotes"); /*MCM_TENANT_REPORTS_V4*/
class CallReportsController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.capabilities = async (_request, response) => {
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: "Success.", result: Object.assign({}, callReports_1.CAPABILITIES) },
            }));
        };
        this.report = (name) => async (request, response) => {
            const started = Date.now();
            try {
                const globalReq = request;
                const result = await callReports_1.REPORTS[name](globalReq.tenantDbName, request.body || {}, globalReq.user);
                const ms = Date.now() - started;
                if (ms > 3000)
                    console.warn(`[CALL_REPORTS] ${name} took ${ms} ms on ${globalReq.tenantDbName}`);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }));
            }
            catch (error) {
                if (error instanceof callReports_1.ReportInputError) {
                    return super.handleError(error, error, response);
                }
                console.error(`[CALL_REPORTS] ${name} failed:`, (error === null || error === void 0 ? void 0 : error.message) || error);
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, { message: "The call report could not be built." }, response);
            }
        };
        this.summary = this.report("summary");
        this.repeatCallers = this.report("repeat-callers");
        this.dids = this.report("dids");
        this.quality = this.report("quality");
        this.cost = this.report("cost");
        this.users = this.report("users");
        this.list = this.report("list"); /*MCM_TENANT_REPORTS_V2*/
        this.rings = this.report("rings"); /*MCM_TENANT_REPORTS_V4*/
        /*MCM_TENANT_REPORTS_V4 coaching notes: the same envelope; 403 / 404 / 422 carry their message. */
        this.note = (name) => async (request, response) => {
            try {
                const globalReq = request;
                const result = await coachingNotes_1.NOTES[name](globalReq.tenantDbName, request.body || {}, globalReq.user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                if (error instanceof callReports_1.ReportInputError) {
                    return super.handleError(error, error, response);
                }
                console.error(`[COACHING_NOTES] ${name} failed:`, (error === null || error === void 0 ? void 0 : error.message) || error);
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, { message: "The coaching notes could not be read or saved." }, response);
            }
        };
        this.notesList = this.note("list");
        this.notesCreate = this.note("create");
        this.notesUpdate = this.note("update");
        this.notesDelete = this.note("delete");
    }
}
exports.CallReportsController = CallReportsController;
