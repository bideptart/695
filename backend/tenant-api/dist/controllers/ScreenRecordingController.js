"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScreenRecordingController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const ScreenRecordingRepository_1 = require("../repositories/ScreenRecordingRepository");
/** Agent screen recordings: link one to a call after the browser uploaded it,
 *  and find the ones belonging to a page of call rows. */
class ScreenRecordingController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.save = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const body = request.body || {};
                const result = await ScreenRecordingRepository_1.ScreenRecordingRepository.save(globalReq.tenantDbName, String(((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid) || ""), {
                    call_uuid: body.call_uuid,
                    extension: body.extension,
                    file_name: body.file_name,
                    mime: body.mime,
                    size_bytes: body.size_bytes,
                    duration_seconds: body.duration_seconds,
                    started_at: body.started_at,
                    ended_at: body.ended_at,
                    source: body.source,
                    source_id: body.source_id,
                });
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Saved.", result } }));
            }
            catch (error) {
                return this.fail(error, response);
            }
        };
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const body = request.body || {};
                const ids = Array.isArray(body.call_uuids) ? body.call_uuids.map((v) => String(v)) : [];
                let result = ids.length ? await ScreenRecordingRepository_1.ScreenRecordingRepository.map(globalReq.tenantDbName, ids) : {};
                if (body.extension && body.from && body.to) {
                    const from = new Date(body.from);
                    const to = new Date(body.to);
                    if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
                        const rows = await ScreenRecordingRepository_1.ScreenRecordingRepository.byExtensionWindow(globalReq.tenantDbName, String(body.extension), from, to);
                        result = Object.assign(Object.assign({}, result), { __window__: rows.map((r) => r.get({ plain: true })) });
                    }
                }
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                return this.fail(error, response);
            }
        };
    }
    fail(error, response) {
        if (!super.isNull(error === null || error === void 0 ? void 0 : error.status))
            return super.handleError(error, error, response);
        if (error instanceof Error && !/^(Sequelize|Connection)/.test(error.name)) {
            return super.handleError(ApiErrors_1.ApiErrors.Unexpected, error, response);
        }
        return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
    }
}
exports.ScreenRecordingController = ScreenRecordingController;
//# sourceMappingURL=ScreenRecordingController.js.map