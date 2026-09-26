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
