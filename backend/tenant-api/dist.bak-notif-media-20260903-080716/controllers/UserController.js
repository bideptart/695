"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const UserRepository_1 = require("../repositories/UserRepository");
class UserController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.userInvolvement = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const body = request.body;
                const result = await UserRepository_1.UserRepository.userInvolvement(tenantDbName, body, user);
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
        this.tenantCompanyList = async (request, response) => {
            try {
                const globalReq = request.body;
                const result = await UserRepository_1.UserRepository.tenantCompanyList(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName);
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
exports.UserController = UserController;
//# sourceMappingURL=UserController.js.map