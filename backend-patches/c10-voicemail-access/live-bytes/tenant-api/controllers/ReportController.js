"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportController = void 0;
const BaseController_1 = require("../controllers/BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const CallListRepository_1 = require("../repositories/CallListRepository");
const ResponseModel_1 = require("./ResponseModel");
class ReportController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.callHistory = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callHistory(tenantDbName, callListRequest, user);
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
        this.localCallList = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.getLocalCallList(tenantDbName, callListRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }));
            }
            catch (error) {
                if (super.isNull(error.status)) {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
                else {
                    super.handleError(error, error, response);
                }
            }
        };
        this.callList = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.getCallListNew(tenantDbName, callListRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.phoneCallList = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.getPhoneCallList(tenantDbName, callListRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.callAnalytics = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callAnalytics(tenantDbName, callListRequest);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.inboundCalls = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const inboundCallRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.inboundCalls(tenantDbName, inboundCallRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }));
                // if (result.success) {
                //     response.status(200).send(
                //         new ResponseModel({
                //             success: true,
                //             data: { message: "Success.", result },
                //         }),
                //     );
                // } else {
                //     response.status(400).send(
                //         new ResponseModel({
                //             success: false,
                //             data: { message: `Failed. ${result.message}` },
                //         }),
                //     );
                // }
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
        this.callVolume = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callVolumeRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callVolume(tenantDbName, callVolumeRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }));
                // if (result.success) {
                //     response.status(200).send(
                //         new ResponseModel({
                //             success: true,
                //             data: { message: "Success.", result },
                //         }),
                //     );
                // } else {
                //     response.status(400).send(
                //         new ResponseModel({
                //             success: false,
                //             data: { message: `Failed. ${result.message}` },
                //         }),
                //     );
                // }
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
        this.reportAgents = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const reportAgentRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.reportAgents(tenantDbName, reportAgentRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.callQueueList = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callQueueRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callQueueList(tenantDbName, callQueueRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.callQueueSeries = async (request, response) => {
            try {
                const globalReq = request;
                const result = await CallListRepository_1.CallListRepository.queueSeries(globalReq.tenantDbName, request.body, globalReq.user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.callQueue = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callQueueRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callQueue(tenantDbName, callQueueRequest, user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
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
        this.callListStats = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.getCallListStats(tenantDbName, callListRequest, user);
                if (result.success) {
                    response.status(200).send(new ResponseModel_1.ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }));
                }
                else {
                    response.status(400).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }));
                }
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
        this.callGraph = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callGraph(tenantDbName, callListRequest, user);
                if (result.success) {
                    response.status(200).send(new ResponseModel_1.ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }));
                }
                else {
                    response.status(400).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }));
                }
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
        // public reportLiveDashboard = async (request: Request, response: Response): Promise<any> => {
        //     try {
        //         const globalReq = request as GlobalRequest;
        //         const tenantDbName = globalReq.tenantDbName;
        //         const user = globalReq.user;
        //         const callListRequest: any = request.body;
        //         const result = await CallListRepository.reportLiveDashboard(
        //             tenantDbName,
        //             callListRequest,
        //             user,
        //         );
        //         if (result.success) {
        //             response.status(200).send(
        //                 new ResponseModel({
        //                     success: true,
        //                     data: { message: "Success.", result },
        //                 }),
        //             );
        //         } else {
        //             response.status(400).send(
        //                 new ResponseModel({
        //                     success: false,
        //                     data: { message: `Failed. ${result.message}` },
        //                 }),
        //             );
        //         }
        //     } catch (error) {
        //         if (!super.isNull(error.status)) {
        //             super.handleError(error, error, response);
        //         } else {
        //             super.handleError(ApiErrors.ServerError, error, response);
        //         }
        //     }
        // };
        this.callHistoryById = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const uuid = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid;
                const callListRequest = request.body;
                const result = await CallListRepository_1.CallListRepository.callHistoryById(tenantDbName, user, uuid, callListRequest);
                if (result.success) {
                    response.status(200).send(new ResponseModel_1.ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }));
                }
                else {
                    response.status(400).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }));
                }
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
        this.callHistoryDelete = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const user = globalReq.user;
                const uuid = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.uuid;
                const result = await CallListRepository_1.CallListRepository.callHistoryDeleteById(tenantDbName, user, uuid);
                if (result.success) {
                    response.status(200).send(new ResponseModel_1.ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }));
                }
                else {
                    response.status(400).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }));
                }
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
        this.sendVoicemail = async (request, response) => {
            try {
                const requestedData = request.body;
                const result = await CallListRepository_1.CallListRepository.sendVoicemail(requestedData);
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
        this.sendEmailWebhook = async (request, response) => {
            try {
                const requestedData = request.body;
                const result = await CallListRepository_1.CallListRepository.sendEmailWebhook(requestedData);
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
        this.callContactActivity = async (request, response) => {
            try {
                const globalReq = request;
                const tenantDbName = globalReq.tenantDbName;
                const requestedData = request.body;
                const result = await CallListRepository_1.CallListRepository.callContactActivity(tenantDbName, requestedData);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success.",
                        result
                    },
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
exports.ReportController = ReportController;
//# sourceMappingURL=ReportController.js.map