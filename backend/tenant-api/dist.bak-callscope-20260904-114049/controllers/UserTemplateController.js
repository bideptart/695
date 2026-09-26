"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserTemplateController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const UserTemplateRepository_1 = require("../repositories/UserTemplateRepository");
class UserTemplateController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const inputRequest = request.body;
                const result = await UserTemplateRepository_1.UserTemplateRepository.list(tenantDbName, inputRequest, user);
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
                const inputRequest = request.body;
                const result = await UserTemplateRepository_1.UserTemplateRepository.upsert(tenantDbName, inputRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: `Template ${(inputRequest === null || inputRequest === void 0 ? void 0 : inputRequest.uuid) ? 'updated' : 'created'} successfully`, result },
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
                const result = await UserTemplateRepository_1.UserTemplateRepository.remove(tenantDbName, uuid);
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
                const result = await UserTemplateRepository_1.UserTemplateRepository.info(tenantDbName, (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid);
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
exports.UserTemplateController = UserTemplateController;
//# sourceMappingURL=UserTemplateController.js.map