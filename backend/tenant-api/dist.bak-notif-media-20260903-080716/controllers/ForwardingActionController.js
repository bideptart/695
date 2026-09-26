"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ForwardingActionController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const ForwardingActionRepository_1 = require("../repositories/ForwardingActionRepository");
class ForwardingActionController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.forwardingActionList = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const body = request.body;
                const result = await ForwardingActionRepository_1.ForwardingActionRepository.forwardingActionList(tenantDbName, body, user);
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
        // public upsert = async (request: express.Request, response: Response): Promise<any> => {
        //     try {
        //         const globalReq = request as GlobalRequest;
        //         const tenantDbName: string = globalReq.tenantDbName;
        //         const user: User = globalReq.user;
        //         const body: IDepartmentBody = request.body;
        //         const result = await DepartmentRepository.upsert(tenantDbName, body, user);
        //         return response.status(200).send(
        //             new ResponseModel({
        //                 success: true,
        //                 data: { message: 'Success', result },
        //             }),
        //         );
        //     } catch (error) {
        //         if (!super.isNull(error.status)) {
        //             super.handleError(error, error, response);
        //         } else {
        //             super.handleError(ApiErrors.ServerError, error, response);
        //         }
        //     }
        // };
        // public remove = async (request: express.Request, response: Response): Promise<any> => {
        //     try {
        //         const globalReq = request as GlobalRequest;
        //         const tenantDbName = globalReq.tenantDbName;
        //         const uuid = request?.params?.uuid;
        //         const result = await DepartmentRepository.remove(tenantDbName, uuid);
        //         return response.status(200).send(
        //             new ResponseModel({
        //                 success: true,
        //                 data: { message: 'Success', result },
        //             }),
        //         );
        //     } catch (error) {
        //         if (!super.isNull(error.status)) {
        //             super.handleError(error, error, response);
        //         } else {
        //             super.handleError(ApiErrors.ServerError, error, response);
        //         }
        //     }
        // };
        // public info = async (request: express.Request, response: Response): Promise<any> => {
        //     try {
        //         const globalReq = request as GlobalRequest;
        //         const tenantDbName = globalReq.tenantDbName;
        //         const result = await DepartmentRepository.info(tenantDbName, request?.params?.uuid);
        //         return response.status(200).send(
        //             new ResponseModel({
        //                 success: true,
        //                 data: { message: 'Success', result },
        //             }),
        //         );
        //     } catch (error) {
        //         if (!super.isNull(error.status)) {
        //             super.handleError(error, error, response);
        //         } else {
        //             super.handleError(ApiErrors.ServerError, error, response);
        //         }
        //     }
        // };
    }
}
exports.ForwardingActionController = ForwardingActionController;
//# sourceMappingURL=ForwardingActionController.js.map