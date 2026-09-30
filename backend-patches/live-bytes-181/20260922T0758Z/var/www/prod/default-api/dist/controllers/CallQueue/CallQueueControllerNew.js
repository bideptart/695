"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const CampaignApiService_1 = require("../../services/CampaignApiService");
const ResponseModel_1 = require("../../base/ResponseModel");
class callQueueControllerNew extends BaseController_1.default {
    callQueueSave(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/upsert", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    getCallQueueList(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/list", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    getCallQueueDetail(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/info", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    removeCallQueue(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/delete", "DELETE", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    getRoleBasedQueue(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/role-based-queue", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    /* In-queue callbacks: who is holding a place to be called back, and a
       supervisor withdrawing one. campaign-api owns the ledger; both calls
       are forwarded as they are, like every other queue call here. */
    listQueueCallbacks(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.forwardToCampaignApi("queue/callbacks/list", request, response);
        });
    }
    cancelQueueCallback(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.forwardToCampaignApi("queue/callbacks/cancel", request, response);
        });
    }
    forwardToCampaignApi(path, request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi(path, "POST", requestedData, req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    getQueueInvolvement(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/queue-involvement", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    /* Duty (start / break / end shift, ready again) and the duty list: forwarded
       verbatim to campaign-api, which owns the queue-agent rows. */
    setAgentDuty(request, response) {
        return this.forwardToCampaignApi("queue/agent/duty", request, response);
    }
    listAgentDuty(request, response) {
        return this.forwardToCampaignApi("queue/agent/duty/list", request, response);
    }
    /* Agent-day reports: forwarded verbatim to campaign-api, which holds the
       duty history. campaign-api decides who may read what (an agent sees
       their own day only). */
    /* Workforce: forwarded verbatim to campaign-api, which decides reach. */
    workforceScheduleList(request, response) {
        return this.forwardToCampaignApi("queue/workforce/schedule/list", request, response);
    }
    workforceScheduleSave(request, response) {
        return this.forwardToCampaignApi("queue/workforce/schedule/save", request, response);
    }
    workforceSchedulePublish(request, response) {
        return this.forwardToCampaignApi("queue/workforce/schedule/publish", request, response);
    }
    workforceTimeOffList(request, response) {
        return this.forwardToCampaignApi("queue/workforce/timeoff/list", request, response);
    }
    workforceTimeOffRequest(request, response) {
        return this.forwardToCampaignApi("queue/workforce/timeoff/request", request, response);
    }
    workforceTimeOffDecide(request, response) {
        return this.forwardToCampaignApi("queue/workforce/timeoff/decide", request, response);
    }
    workforceCoverage(request, response) {
        return this.forwardToCampaignApi("queue/workforce/coverage", request, response);
    }
    agentDaySummary(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/summary", request, response);
    }
    agentDayIntervals(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/intervals", request, response);
    }
    agentDayBreaks(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/breaks", request, response);
    }
    agentDayPreview(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/preview", request, response);
    }
    forwardToCampaignApi(path, request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi(path, "POST", request.body, req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: error === null || error === void 0 ? void 0 : error.message, service: error === null || error === void 0 ? void 0 : error.service } }));
                }
                return response.status(500).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: `${error === null || error === void 0 ? void 0 : error.message}` } }));
            }
        });
    }
    setAgentQueueStatus(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/agent/status", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    saveCallNotesDisposition(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes-disposition/save", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    /* mcm:disposition-reads:v1 — wrap-up code usage per queue. The existing
       notes/list next door can only answer for one exact contactPhone (its
       validator REQUIRES `phone`), so it can never say what a queue's codes
       were. This one can. */
    summaryCallNotesDisposition(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes-disposition/summary", "POST", request.body || {}, req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    listCallNotesDisposition(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes/list", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
}
exports.default = callQueueControllerNew;
