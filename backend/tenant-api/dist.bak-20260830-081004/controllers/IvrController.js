"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IvrController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const IvrRepository_1 = require("../repositories/IvrRepository");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
class IvrController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.upsertIvr = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const tenantUserUuid = globalReq.user.userUuid;
                const ivr = globalReq.body;
                const result = await IvrRepository_1.IvrRepository.upsertIvr(tenantDbName, tenantUserUuid, ivr);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "IVR saved successfully.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.ivrList = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const listIvr = globalReq.body;
                const result = await IvrRepository_1.IvrRepository.ivrList(tenantDbName, listIvr);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Ivr List.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.ivrDelete = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const deleteIvr = globalReq.body;
                const result = await IvrRepository_1.IvrRepository.ivrDelete(tenantDbName, deleteIvr);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "IVR deleted successfully.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.ivrInfo = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const deleteIvr = globalReq.body;
                const result = await IvrRepository_1.IvrRepository.ivrInfo(tenantDbName, (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "IVR info retrieved successfully.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.setDeleteMemberStatusIvr = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const requestedData = globalReq.body;
                const result = await IvrRepository_1.IvrRepository.setDeleteMemberStatusIvr(tenantDbName, requestedData);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
    }
}
exports.IvrController = IvrController;
//# sourceMappingURL=IvrController.js.map