"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CallHandlingController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const CallHandlingRepository_1 = require("../repositories/CallHandlingRepository");
class CallHandlingController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallHandlingRepository_1.CallHandlingRepository.list(tenantDbName, callListRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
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
        this.upsert = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const contactRequest = request.body;
                const result = await CallHandlingRepository_1.CallHandlingRepository.upsert(tenantDbName, contactRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: `Template ${(contactRequest === null || contactRequest === void 0 ? void 0 : contactRequest.uuid) ? 'updated' : 'created'} successfully`, result },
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
        this.remove = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const uuid = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid;
                const result = await CallHandlingRepository_1.CallHandlingRepository.remove(tenantDbName, uuid);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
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
        this.info = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const result = await CallHandlingRepository_1.CallHandlingRepository.info(tenantDbName, (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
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
exports.CallHandlingController = CallHandlingController;
//# sourceMappingURL=CallHandlingController.js.map