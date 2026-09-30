"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoachingTeamController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const CoachingTeamRepository_1 = require("../repositories/CoachingTeamRepository");
/**
 * Coaching teams: coaches and the trainees they look after, and whether the
 * trainees' calls are recorded for review. See CoachingTeamModel for why this
 * is its own kind of team.
 */
class CoachingTeamController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const body = request.body || {};
                const result = await CoachingTeamRepository_1.CoachingTeamRepository.list(globalReq.tenantDbName, String(body.search || ""), Number(body.page) || 1, Number(body.limit) || 100);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                return this.fail(error, response);
            }
        };
        this.get = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const uuid = String(((_a = request.params) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
                if (!uuid)
                    return super.handleError(ApiErrors_1.ApiErrors.Unexpected, new Error("uuid is required"), response);
                const result = await CoachingTeamRepository_1.CoachingTeamRepository.get(globalReq.tenantDbName, uuid);
                if (!result)
                    return super.handleError(ApiErrors_1.ApiErrors.NotFound, new Error("Coaching team not found"), response);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                return this.fail(error, response);
            }
        };
        /** The teams the signed-in person coaches, and the ones they are trained in. */
        this.mine = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const result = await CoachingTeamRepository_1.CoachingTeamRepository.mine(globalReq.tenantDbName, String(((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid) || ""));
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                return this.fail(error, response);
            }
        };
        this.save = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const body = request.body || {};
                const result = await CoachingTeamRepository_1.CoachingTeamRepository.save(globalReq.tenantDbName, String(((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid) || ""), {
                    uuid: body.uuid,
                    name: body.name,
                    description: body.description,
                    coaches: body.coaches,
                    trainees: body.trainees,
                    record_calls: body.record_calls,
                    record_screen: body.record_screen === true,
                });
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Saved.", result } }));
            }
            catch (error) {
                return this.fail(error, response);
            }
        };
        this.remove = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const uuid = String(((_a = request.params) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
                if (!uuid)
                    return super.handleError(ApiErrors_1.ApiErrors.Unexpected, new Error("uuid is required"), response);
                const removed = await CoachingTeamRepository_1.CoachingTeamRepository.remove(globalReq.tenantDbName, uuid);
                if (!removed)
                    return super.handleError(ApiErrors_1.ApiErrors.NotFound, new Error("Coaching team not found"), response);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Deleted.", result: { uuid } } }));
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
exports.CoachingTeamController = CoachingTeamController;
//# sourceMappingURL=CoachingTeamController.js.map