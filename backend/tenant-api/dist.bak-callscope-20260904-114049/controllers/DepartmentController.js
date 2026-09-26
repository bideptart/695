"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DepartmentController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const DepartmentRepository_1 = require("../repositories/DepartmentRepository");
class DepartmentController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const body = request.body;
                const result = await DepartmentRepository_1.DepartmentRepository.list(tenantDbName, body, user);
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
                const body = request.body;
                const result = await DepartmentRepository_1.DepartmentRepository.upsert(tenantDbName, body, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: `Department ${(body === null || body === void 0 ? void 0 : body.uuid) ? 'updated' : 'created'} successfully`, result },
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
                const result = await DepartmentRepository_1.DepartmentRepository.remove(tenantDbName, uuid);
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
                const result = await DepartmentRepository_1.DepartmentRepository.info(tenantDbName, (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid);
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
        this.roleBasedDepartment = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const result = await DepartmentRepository_1.DepartmentRepository.roleBasedDepartment(tenantDbName, user);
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
        this.setDeleteMemberStatusGroup = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const requestedData = globalReq.body;
                const result = await DepartmentRepository_1.DepartmentRepository.setDeleteMemberStatusGroup(tenantDbName, requestedData, (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid);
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
        this.profileUpdateCall = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const body = request.body;
                const result = await DepartmentRepository_1.DepartmentRepository.profileUpdateCall(tenantDbName, body);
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
exports.DepartmentController = DepartmentController;
//# sourceMappingURL=DepartmentController.js.map