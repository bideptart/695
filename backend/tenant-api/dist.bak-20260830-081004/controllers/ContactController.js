"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ContactController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const ContactRepository_1 = require("../repositories/ContactRepository");
class ContactController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.list = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await ContactRepository_1.ContactRepository.list(tenantDbName, callListRequest, user);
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
        this.bulkUpsert = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const contactRequest = request.body;
                const result = await ContactRepository_1.ContactRepository.bulkUpsert(tenantDbName, contactRequest, user);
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
                const result = await ContactRepository_1.ContactRepository.upsert(tenantDbName, contactRequest, user);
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
        this.remove = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const uuid = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid;
                const result = await ContactRepository_1.ContactRepository.remove(tenantDbName, uuid);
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
        this.markFav = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const uuid = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid;
                const result = await ContactRepository_1.ContactRepository.markFav(tenantDbName, uuid);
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
                const phone = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.phone;
                const result = await ContactRepository_1.ContactRepository.info(tenantDbName, phone);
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
exports.ContactController = ContactController;
//# sourceMappingURL=ContactController.js.map