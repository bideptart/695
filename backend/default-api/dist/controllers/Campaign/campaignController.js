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
exports.CampaignController = void 0;
const ResponseModel_1 = require("../../base/ResponseModel");
const Company_1 = __importDefault(require("../../models/Company"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const User_1 = __importDefault(require("../../models/User"));
const CampaignApiService_1 = require("../../services/CampaignApiService");
const BaseController_1 = __importDefault(require("../BaseController"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const sequelize_1 = require("sequelize");
const SocketApiService_1 = require("../../services/SocketApiService");
const CRMApiService_1 = require("../../services/CRMApiService");
class CampaignController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.campaignUserContextByUuid = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const userUuid = String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.user_uuid) || "").trim();
                if (!userUuid) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "user_uuid is required",
                        },
                    }));
                }
                const userDetail = yield User_1.default.findOne({
                    where: {
                        uuid: userUuid,
                    },
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "role",
                        "first_name",
                        "last_name",
                        "extension",
                        "caller_id",
                    ],
                    include: [
                        {
                            model: Company_1.default,
                            as: "company",
                            attributes: ["db_name"],
                            required: false,
                        },
                    ],
                });
                if (!userDetail) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "User not found",
                        },
                    }));
                }
                const connectionTenant = ((_b = userDetail === null || userDetail === void 0 ? void 0 : userDetail.company) === null || _b === void 0 ? void 0 : _b.db_name) || "";
                const username = [userDetail === null || userDetail === void 0 ? void 0 : userDetail.first_name, userDetail === null || userDetail === void 0 ? void 0 : userDetail.last_name]
                    .filter(Boolean)
                    .join(" ")
                    .trim() || null;
                const domain = connectionTenant
                    ? connectionTenant
                        .replace("mcm_", "")
                        .concat((_c = process.env.DOMAIN_SUFFIX) !== null && _c !== void 0 ? _c : "")
                        .replace("@", ".")
                    : undefined;
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        user_uuid: String((userDetail === null || userDetail === void 0 ? void 0 : userDetail.uuid) || ""),
                        company_uuid: String((userDetail === null || userDetail === void 0 ? void 0 : userDetail.company_uuid) || ""),
                        role: (_d = userDetail === null || userDetail === void 0 ? void 0 : userDetail.role) !== null && _d !== void 0 ? _d : null,
                        username,
                        extension: (userDetail === null || userDetail === void 0 ? void 0 : userDetail.extension) !== null &&
                            (userDetail === null || userDetail === void 0 ? void 0 : userDetail.extension) !== undefined
                            ? String(userDetail === null || userDetail === void 0 ? void 0 : userDetail.extension)
                            : "",
                        callerId: (_e = userDetail === null || userDetail === void 0 ? void 0 : userDetail.caller_id) !== null && _e !== void 0 ? _e : null,
                        userFromName: username || undefined,
                        domain,
                        connectionTenant,
                    },
                }));
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request.auth;
                const { uuid, company_uuid, domain, first_name, last_name, db_name } = req;
                let requestBody = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("upsert", "POST", requestBody, // Data if it's a POST request
                req);
                if ((_a = campaignApiResponse === null || campaignApiResponse === void 0 ? void 0 : campaignApiResponse.data) === null || _a === void 0 ? void 0 : _a.success) {
                    // Case of new campaign
                    let notificationDesc;
                    if (requestBody === null || requestBody === void 0 ? void 0 : requestBody.campaignId) {
                        notificationDesc = `The campaign ${requestBody === null || requestBody === void 0 ? void 0 : requestBody.name} has been updated by ${first_name} ${last_name}. Campaign activities or settings may now be different.`;
                    }
                    else {
                        notificationDesc = `You've been added to the campaign ${requestBody === null || requestBody === void 0 ? void 0 : requestBody.name} created by ${first_name} ${last_name}. You can now start participating in campaign activities.`;
                    }
                    for (const member of (requestBody === null || requestBody === void 0 ? void 0 : requestBody.members) || []) {
                        const notificationPayloadData = {
                            type: "new_campaign",
                            email_notification: null,
                            extension: member.extension,
                            db_name: db_name,
                            description: notificationDesc,
                            socket_notification: {
                                data: {
                                    domain: domain,
                                    extension: member.extension,
                                    type: "new_campaign",
                                    from: "INTERNAL",
                                    time: new Date(),
                                    description: notificationDesc,
                                    db_name: db_name,
                                },
                            },
                            push_notification: {
                                service_type: "FIREBASE",
                                data: {
                                    user: req,
                                    title: "Campaign",
                                    body: notificationDesc,
                                },
                            },
                            sms_notification: null,
                        };
                        // await SmsController.sendNotification(notificationPayloadData, member?.email);
                    }
                }
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignJoinUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request === null || request === void 0 ? void 0 : request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("join/upsert", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("delete", "DELETE", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.templateCampaignList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("template/list", "POST", requestBody, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.templateCampaignUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("template/upsert", "POST", requestBody, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.templateCampaignDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("template/delete", "DELETE", requestBody, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.templateCampaignDetail = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("template/detail", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.validateAssignedLead = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/validate-assignment", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.changeCampaignState = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("change-state", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        /** Pass-through to the dialer's calling rules for one country (GET). */
        this.campaignCallingRules = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const req = request.auth;
                const country = String((_b = (_a = request.query) === null || _a === void 0 ? void 0 : _a.country) !== null && _b !== void 0 ? _b : "").trim().slice(0, 2);
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi(`calling-rules?country=${encodeURIComponent(country)}`, "GET", undefined, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                return response.status(statusCode).json({ success: false, message });
            }
        });
        this.campaignDetail = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("detail", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignRandomLeads = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("random-leads", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignMemberBasedList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("member-based", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        // ================================  Campaign (Lead) Function ======================
        this.leadList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.addLeadCsvXlsx = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                if (!(request === null || request === void 0 ? void 0 : request.file)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "File is required. Send form-data with key `file`.",
                        },
                    }));
                }
                const uploadFile = request.file;
                console.info("[campaign/lead/upload] inbound request", {
                    hasFile: !!uploadFile,
                    fileName: uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.originalname,
                    mimeType: uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.mimetype,
                    size: uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.size,
                    bodyKeys: Object.keys(request.body || {}),
                    groupId: (_a = request.body) === null || _a === void 0 ? void 0 : _a.groupId,
                    countryPrefix: (_b = request.body) === null || _b === void 0 ? void 0 : _b.countryPrefix,
                    strictCountryCode: (_c = request.body) === null || _c === void 0 ? void 0 : _c.strictCountryCode,
                });
                const req = request.auth;
                const requestObj = { file: request.file, body: request.body };
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/upload", "POST", requestObj, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.deleteLead = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/delete", "DELETE", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.updateLead = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/update", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.memberBasedCampaign = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("member-based", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.activeCampaignList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("active/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.memberCampaignLeadList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("member-leads", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.retryCallLogList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("retry-call-log", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
            }
        });
        this.campaignAnalytics = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("analytics", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
            }
        });
        this.contactActivityCallSave = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            try {
                let requestData = request.body || {};
                const rawDomain = String((_a = requestData === null || requestData === void 0 ? void 0 : requestData.domain) !== null && _a !== void 0 ? _a : "").trim();
                const dbNameFromDomain = rawDomain
                    ? rawDomain.startsWith("mcm_")
                        ? rawDomain
                        : `mcm_${rawDomain.replace(/\.mycountrymobile\.com$/i, "")}`
                    : rawDomain;
                const accountcode = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.accountcode) !== null && _b !== void 0 ? _b : "").trim();
                const dbName = String((_d = (_c = requestData === null || requestData === void 0 ? void 0 : requestData.dbName) !== null && _c !== void 0 ? _c : requestData === null || requestData === void 0 ? void 0 : requestData.db_name) !== null && _d !== void 0 ? _d : dbNameFromDomain).trim();
                if (!accountcode && !dbName) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "accountcode or dbName is required",
                        },
                    }));
                }
                const company = yield Company_1.default.findOne({
                    where: accountcode ? { uuid: accountcode } : { db_name: dbName },
                });
                if (!company) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found",
                        },
                    }));
                }
                requestData.accountcode = accountcode || (company === null || company === void 0 ? void 0 : company.uuid);
                requestData.db_name = company === null || company === void 0 ? void 0 : company.db_name;
                const resolvedCompanyId = String((requestData === null || requestData === void 0 ? void 0 : requestData.accountcode) || (company === null || company === void 0 ? void 0 : company.uuid) || "").trim();
                const connectionTenant = String((company === null || company === void 0 ? void 0 : company.db_name) || "").trim();
                const derivedDomain = rawDomain || (connectionTenant ? connectionTenant.replace("mcm_", "").concat((_e = process.env.DOMAIN_SUFFIX) !== null && _e !== void 0 ? _e : "").replace("@", ".") : "");
                const normalizedExtension = (requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== null && (requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== undefined ? String(requestData === null || requestData === void 0 ? void 0 : requestData.extension).trim() : "";
                let extensionUser = null;
                if (normalizedExtension) {
                    extensionUser = yield User_1.default.findOne({
                        where: {
                            extension: normalizedExtension,
                            company_uuid: requestData.accountcode,
                        },
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "first_name",
                            "last_name",
                            "email",
                            "extension",
                            "role_uuid",
                            "role",
                            "caller_id",
                        ],
                    });
                }
                const firstName = String((_g = (_f = requestData === null || requestData === void 0 ? void 0 : requestData.first_name) !== null && _f !== void 0 ? _f : extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.first_name) !== null && _g !== void 0 ? _g : "").trim();
                const lastName = String((_j = (_h = requestData === null || requestData === void 0 ? void 0 : requestData.last_name) !== null && _h !== void 0 ? _h : extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.last_name) !== null && _j !== void 0 ? _j : "").trim();
                const username = String((_l = (_k = requestData === null || requestData === void 0 ? void 0 : requestData.username) !== null && _k !== void 0 ? _k : requestData === null || requestData === void 0 ? void 0 : requestData.userFromName) !== null && _l !== void 0 ? _l : [firstName, lastName].filter(Boolean).join(" ")).trim();
                requestData = Object.assign(Object.assign({}, requestData), { accountcode: resolvedCompanyId, db_name: connectionTenant, domain: derivedDomain, userDetail: {
                        user_uuid: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.uuid) ? String(extensionUser.uuid) : "",
                        company_uuid: resolvedCompanyId,
                        username,
                        extension: normalizedExtension,
                        role: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role) || null,
                        callerId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.caller_id) || null,
                        userFromName: username,
                        domain: derivedDomain,
                        connectionTenant,
                    }, user: {
                        userId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.uuid) ? String(extensionUser.uuid) : "",
                        companyId: resolvedCompanyId,
                        extension: normalizedExtension,
                        first_name: firstName,
                        last_name: lastName,
                        email: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.email) || "",
                        roleId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role_uuid) ? String(extensionUser.role_uuid) : "",
                        role: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role) || "",
                        domain: derivedDomain || "",
                        db_name: connectionTenant,
                    } });
                let callReceivers = [];
                if (requestData === null || requestData === void 0 ? void 0 : requestData.extension) {
                    let getExtensionUser = yield User_1.default.findOne({ where: { extension: requestData === null || requestData === void 0 ? void 0 : requestData.extension, company_uuid: requestData === null || requestData === void 0 ? void 0 : requestData.accountcode } });
                    callReceivers.push({
                        user_uuid: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.uuid,
                        first_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.first_name,
                        last_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.last_name,
                        email: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.email,
                        extension: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.extension
                    });
                    requestData.callReceivers = callReceivers;
                }
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("calls/contact-activity", "POST", requestData);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.walletUpdateWebhookLegacy = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            try {
                let requestData = request.body || {};
                const rawDomain = String((_a = requestData === null || requestData === void 0 ? void 0 : requestData.domain) !== null && _a !== void 0 ? _a : "").trim();
                const dbNameFromDomain = rawDomain
                    ? rawDomain.startsWith("mcm_")
                        ? rawDomain
                        : `mcm_${rawDomain.replace(/\.mycountrymobile\.com$/i, "")}`
                    : rawDomain;
                const accountcode = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.accountcode) !== null && _b !== void 0 ? _b : "").trim();
                const dbName = String((_d = (_c = requestData === null || requestData === void 0 ? void 0 : requestData.dbName) !== null && _c !== void 0 ? _c : requestData === null || requestData === void 0 ? void 0 : requestData.db_name) !== null && _d !== void 0 ? _d : dbNameFromDomain).trim();
                if (!accountcode && !dbName) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "accountcode or dbName is required",
                        },
                    }));
                }
                const company = yield Company_1.default.findOne({
                    where: accountcode ? { uuid: accountcode } : { db_name: dbName },
                });
                if (!company) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found",
                        },
                    }));
                }
                requestData.accountcode = accountcode || (company === null || company === void 0 ? void 0 : company.uuid);
                requestData.db_name = company === null || company === void 0 ? void 0 : company.db_name;
                const resolvedCompanyId = String((requestData === null || requestData === void 0 ? void 0 : requestData.accountcode) || (company === null || company === void 0 ? void 0 : company.uuid) || "").trim();
                const connectionTenant = String((company === null || company === void 0 ? void 0 : company.db_name) || "").trim();
                const derivedDomain = rawDomain || (connectionTenant ? connectionTenant.replace("mcm_", "").concat((_e = process.env.DOMAIN_SUFFIX) !== null && _e !== void 0 ? _e : "").replace("@", ".") : "");
                const normalizedExtension = (requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== null && (requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== undefined ? String(requestData === null || requestData === void 0 ? void 0 : requestData.extension).trim() : "";
                let extensionUser = null;
                if (normalizedExtension) {
                    extensionUser = yield User_1.default.findOne({
                        where: {
                            extension: normalizedExtension,
                            company_uuid: requestData.accountcode,
                        },
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "first_name",
                            "last_name",
                            "email",
                            "extension",
                            "role_uuid",
                            "role",
                            "caller_id",
                        ],
                    });
                }
                const firstName = String((_g = (_f = requestData === null || requestData === void 0 ? void 0 : requestData.first_name) !== null && _f !== void 0 ? _f : extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.first_name) !== null && _g !== void 0 ? _g : "").trim();
                const lastName = String((_j = (_h = requestData === null || requestData === void 0 ? void 0 : requestData.last_name) !== null && _h !== void 0 ? _h : extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.last_name) !== null && _j !== void 0 ? _j : "").trim();
                const username = String((_l = (_k = requestData === null || requestData === void 0 ? void 0 : requestData.username) !== null && _k !== void 0 ? _k : requestData === null || requestData === void 0 ? void 0 : requestData.userFromName) !== null && _l !== void 0 ? _l : [firstName, lastName].filter(Boolean).join(" ")).trim();
                requestData = Object.assign(Object.assign({}, requestData), { accountcode: resolvedCompanyId, db_name: connectionTenant, domain: derivedDomain, userDetail: {
                        user_uuid: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.uuid) ? String(extensionUser.uuid) : "",
                        company_uuid: resolvedCompanyId,
                        username,
                        extension: normalizedExtension,
                        role: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role) || null,
                        callerId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.caller_id) || null,
                        userFromName: username,
                        domain: derivedDomain,
                        connectionTenant,
                    }, user: {
                        userId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.uuid) ? String(extensionUser.uuid) : "",
                        companyId: resolvedCompanyId,
                        extension: normalizedExtension,
                        first_name: firstName,
                        last_name: lastName,
                        email: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.email) || "",
                        roleId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role_uuid) ? String(extensionUser.role_uuid) : "",
                        role: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role) || "",
                        domain: derivedDomain || "",
                        db_name: connectionTenant,
                    } });
                let callReceivers = [];
                if (requestData === null || requestData === void 0 ? void 0 : requestData.extension) {
                    let getExtensionUser = yield User_1.default.findOne({ where: { extension: requestData === null || requestData === void 0 ? void 0 : requestData.extension, company_uuid: requestData === null || requestData === void 0 ? void 0 : requestData.accountcode } });
                    callReceivers.push({
                        user_uuid: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.uuid,
                        first_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.first_name,
                        last_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.last_name,
                        email: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.email,
                        extension: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.extension
                    });
                    requestData.callReceivers = callReceivers;
                }
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("calls/wallet-update-webhook", "POST", requestData);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.walletUpdateWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u;
            try {
                let requestData = request.body || {};
                const rawDomain = String((_a = requestData === null || requestData === void 0 ? void 0 : requestData.domain) !== null && _a !== void 0 ? _a : "").trim();
                const dbNameFromDomain = rawDomain
                    ? rawDomain.startsWith("mcm_")
                        ? rawDomain
                        : `mcm_${rawDomain.replace(/\.mycountrymobile\.com$/i, "")}`
                    : rawDomain;
                const accountcode = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.accountcode) !== null && _b !== void 0 ? _b : "").trim();
                const dbName = String((_d = (_c = requestData === null || requestData === void 0 ? void 0 : requestData.dbName) !== null && _c !== void 0 ? _c : requestData === null || requestData === void 0 ? void 0 : requestData.db_name) !== null && _d !== void 0 ? _d : dbNameFromDomain).trim();
                if (!accountcode && !dbName) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "accountcode or dbName is required",
                        },
                    }));
                }
                const company = yield Company_1.default.findOne({
                    where: accountcode ? { uuid: accountcode } : { db_name: dbName },
                });
                if (!company) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found",
                        },
                    }));
                }
                requestData.accountcode = accountcode || (company === null || company === void 0 ? void 0 : company.uuid);
                requestData.db_name = company === null || company === void 0 ? void 0 : company.db_name;
                const resolvedCompanyId = String((requestData === null || requestData === void 0 ? void 0 : requestData.accountcode) || (company === null || company === void 0 ? void 0 : company.uuid) || "").trim();
                const connectionTenant = String((company === null || company === void 0 ? void 0 : company.db_name) || "").trim();
                const derivedDomain = rawDomain || (connectionTenant ? connectionTenant.replace("mcm_", "").concat((_e = process.env.DOMAIN_SUFFIX) !== null && _e !== void 0 ? _e : "").replace("@", ".") : "");
                const normalizedExtension = (requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== null && (requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== undefined ? String(requestData === null || requestData === void 0 ? void 0 : requestData.extension).trim() : "";
                let extensionUser = null;
                if (normalizedExtension) {
                    extensionUser = yield User_1.default.findOne({
                        where: {
                            extension: normalizedExtension,
                            company_uuid: requestData.accountcode,
                        },
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "first_name",
                            "last_name",
                            "email",
                            "extension",
                            "role_uuid",
                            "role",
                            "caller_id",
                        ],
                    });
                }
                const firstName = String((_g = (_f = requestData === null || requestData === void 0 ? void 0 : requestData.first_name) !== null && _f !== void 0 ? _f : extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.first_name) !== null && _g !== void 0 ? _g : "").trim();
                const lastName = String((_j = (_h = requestData === null || requestData === void 0 ? void 0 : requestData.last_name) !== null && _h !== void 0 ? _h : extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.last_name) !== null && _j !== void 0 ? _j : "").trim();
                const username = String((_l = (_k = requestData === null || requestData === void 0 ? void 0 : requestData.username) !== null && _k !== void 0 ? _k : requestData === null || requestData === void 0 ? void 0 : requestData.userFromName) !== null && _l !== void 0 ? _l : [firstName, lastName].filter(Boolean).join(" ")).trim();
                requestData = Object.assign(Object.assign({}, requestData), { accountcode: resolvedCompanyId, db_name: connectionTenant, domain: derivedDomain, userDetail: {
                        user_uuid: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.uuid) ? String(extensionUser.uuid) : "",
                        company_uuid: resolvedCompanyId,
                        username,
                        extension: normalizedExtension,
                        role: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role) || null,
                        callerId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.caller_id) || null,
                        userFromName: username,
                        domain: derivedDomain,
                        connectionTenant,
                    }, user: {
                        userId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.uuid) ? String(extensionUser.uuid) : "",
                        companyId: resolvedCompanyId,
                        extension: normalizedExtension,
                        first_name: firstName,
                        last_name: lastName,
                        email: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.email) || "",
                        roleId: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role_uuid) ? String(extensionUser.role_uuid) : "",
                        role: (extensionUser === null || extensionUser === void 0 ? void 0 : extensionUser.role) || "",
                        domain: derivedDomain || "",
                        db_name: connectionTenant,
                    } });
                let callReceivers = [];
                if (requestData === null || requestData === void 0 ? void 0 : requestData.extension) {
                    let getExtensionUser = yield User_1.default.findOne({ where: { extension: requestData === null || requestData === void 0 ? void 0 : requestData.extension, company_uuid: requestData === null || requestData === void 0 ? void 0 : requestData.accountcode } });
                    callReceivers.push({
                        user_uuid: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.uuid,
                        first_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.first_name,
                        last_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.last_name,
                        email: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.email,
                        extension: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.extension
                    });
                    requestData.callReceivers = callReceivers;
                }
                void CampaignApiService_1.CampaignApiService.callCampaignApi("calls/wallet-update-webhook", "POST", requestData).catch((err) => {
                });
                void CRMApiService_1.CRMApiService.callCRMApi(`create-call-log`, "POST", requestData, {
                    company_uuid: (_m = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _m === void 0 ? void 0 : _m.companyId,
                    uuid: (_o = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _o === void 0 ? void 0 : _o.userId,
                    first_name: (_p = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _p === void 0 ? void 0 : _p.first_name,
                    last_name: (_q = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _q === void 0 ? void 0 : _q.last_name,
                    role: (_r = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _r === void 0 ? void 0 : _r.role,
                    extension: (_s = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _s === void 0 ? void 0 : _s.extension,
                    domain: (_t = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _t === void 0 ? void 0 : _t.domain,
                    caller_id: (_u = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _u === void 0 ? void 0 : _u.callerId,
                }).catch((err) => {
                });
            }
            catch (error) {
            }
            finally {
                return response.status(200).json({});
            }
        });
        this.callcenterUpdateWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestData = request.body || {};
                yield SocketApiService_1.SocketApiService.callSocketApi("callcenter-update-webhook", "POST", requestData);
            }
            catch (error) {
            }
            finally {
                return response.status(200).json({});
            }
        });
        this.campaignAvailableDidList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const req = request.auth;
                const requestBody = request.body || {};
                const page = Math.max(Number(requestBody === null || requestBody === void 0 ? void 0 : requestBody.page) || 1, 1);
                const standardLimit = Math.max(Number(requestBody === null || requestBody === void 0 ? void 0 : requestBody.limit) || 25, 1);
                const initialLargeLimit = 200;
                let skip = 0;
                let currentLimit = initialLargeLimit;
                if (page > 1) {
                    skip = initialLargeLimit + (page - 2) * standardLimit;
                    currentLimit = standardLimit;
                }
                const companyId = String((req === null || req === void 0 ? void 0 : req.company_uuid) || "").trim();
                const allowedSortKeys = new Set(["created_at", "did_number", "did_name"]);
                const requestedSortKey = String(((_a = requestBody === null || requestBody === void 0 ? void 0 : requestBody.sort) === null || _a === void 0 ? void 0 : _a.key) || "created_at").trim();
                const sortKey = allowedSortKeys.has(requestedSortKey) ? requestedSortKey : "created_at";
                const sortOrder = ((_b = requestBody === null || requestBody === void 0 ? void 0 : requestBody.sort) === null || _b === void 0 ? void 0 : _b.desc) === true ||
                    String((_c = requestBody === null || requestBody === void 0 ? void 0 : requestBody.sort) === null || _c === void 0 ? void 0 : _c.desc).toUpperCase() === "DESC"
                    ? "DESC"
                    : "ASC";
                const campaignTypePredicates = [
                    (0, sequelize_1.literal)(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`),
                    (0, sequelize_1.literal)(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`),
                    (0, sequelize_1.literal)(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`),
                    (0, sequelize_1.literal)(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`),
                ];
                const lockedCampaignDid = yield DIDNumber_1.default.findOne({
                    where: {
                        company_uuid: companyId,
                        [sequelize_1.Op.or]: campaignTypePredicates,
                    },
                    order: [["created_at", "ASC"]],
                    attributes: [["uuid", "_id"], "uuid", "did_number", "did_name"],
                    raw: true,
                });
                if (lockedCampaignDid) {
                    return this.sendSuccess(response, globalResponse_1.default.SUCCESS, {
                        rows: page === 1 ? [lockedCampaignDid] : [],
                        total: 1,
                        page,
                        limit: page === 1 ? 1 : currentLimit,
                        totalPages: 1,
                    }, 200);
                }
                const where = {
                    company_uuid: companyId,
                    [sequelize_1.Op.and]: [
                        {
                            user_uuid: {
                                [sequelize_1.Op.or]: ["", null],
                            },
                        },
                        {
                            forward_call_actions: {
                                [sequelize_1.Op.or]: ["", null, "[]"],
                            },
                        },
                    ],
                };
                const search = String((_d = requestBody === null || requestBody === void 0 ? void 0 : requestBody.search) !== null && _d !== void 0 ? _d : "").trim();
                if (search) {
                    const escapedSearch = search.replace(/[\\%_]/g, "\\$&");
                    const numericSearch = search.replace(/\D/g, "");
                    const searchConditions = [
                        {
                            did_number: {
                                [sequelize_1.Op.like]: `%${escapedSearch}%`,
                            },
                        },
                    ];
                    if (numericSearch && numericSearch !== search) {
                        searchConditions.push({
                            did_number: {
                                [sequelize_1.Op.like]: `%${numericSearch}%`,
                            },
                        });
                    }
                    where[sequelize_1.Op.and].push({
                        [sequelize_1.Op.or]: searchConditions,
                    });
                }
                const totalCount = yield DIDNumber_1.default.count({
                    where,
                });
                const rows = yield DIDNumber_1.default.findAll({
                    where,
                    order: [[sortKey, sortOrder]],
                    offset: skip,
                    limit: currentLimit,
                    attributes: [["uuid", "_id"], "uuid", "did_number", "did_name"],
                    raw: true,
                });
                const totalPages = totalCount <= initialLargeLimit
                    ? 1
                    : 1 + Math.ceil((totalCount - initialLargeLimit) / standardLimit);
                return this.sendSuccess(response, globalResponse_1.default.SUCCESS, {
                    rows,
                    total: totalCount,
                    page,
                    limit: currentLimit,
                    totalPages,
                }, 200);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.queuePublicInfo = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/public-info", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        // public contactActivityNoteSave = async (
        //     request: IRequest,
        //     response: Response,
        // ): Promise<any> => {
        //     try {
        //         const req = request.auth as IAuth;
        //         let requestBody = request.body;
        //         const apiResponse = await CampaignApiService.callCampaignApi(
        //             "contact/activity-note/save",
        //             "POST",
        //             requestBody, // Data if it's a POST request
        //             req,
        //         );
        //         return response.status(200).json(apiResponse.data);
        //     } catch (error: unknown) {
        //         const statusCode =
        //             error instanceof CampaignApiError ? error.statusCode : 500;
        //         const message =
        //             error instanceof Error ? error.message : "Unknown error occurred";
        //         const service =
        //             error instanceof CampaignApiError ? error.service : undefined;
        //         return response.status(statusCode).send(
        //             new ResponseModel({
        //                 success: false,
        //                 error: {
        //                     message,
        //                     service,
        //                 },
        //             }),
        //         );
        //     }
        // };
        this.complianceReport = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("compliance/report", "POST", request.body, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({ success: false, error: { message, service } }));
            }
        });
        // ================================  Call Script Function ======================
        this.callScriptUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("call-script/upsert", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.callScriptList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("call-script/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.callScriptById = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("call-script/detail", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.callScriptDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("call-script/delete", "DELETE", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        // ================================ Campaign (Disposition) Function ======================
        this.dispositionUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("disposition/upsert", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.dispositionList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("disposition/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        /* Every /api/campaign/skills/* call, any verb, forwarded as-is to
           campaign-api. */
        this.skillsPassthrough = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request.auth;
                const endpoint = `skills/${String((_a = request.params[0]) !== null && _a !== void 0 ? _a : "").replace(/^\/+/, "")}`;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi(endpoint, request.method.toUpperCase(), requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.dispositionDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("disposition/delete", "DELETE", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.addNumberToDnc = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("dnc/add", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.dncList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("dnc/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.removeDnc = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("dnc/remove", "DELETE", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.dncUpload = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                if (!(request === null || request === void 0 ? void 0 : request.file)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "File is required. Send form-data with key `file`.",
                        },
                    }));
                }
                const req = request.auth;
                const requestObj = {
                    file: request.file,
                    body: request.body,
                };
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("dnc/upload", "POST", requestObj, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        // ================================ Campaign (Group) Function ======================
        this.leadGroupUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/group/upsert", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.leadGroupList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/group/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.leadGroupById = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/group/detail", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.deleteGroup = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("lead/group/delete", "DELETE", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.callStatisticsList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("statistics", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.campaignDropdownList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("dropdown/list", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.memberCallsReport = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("member/call/report", "POST", requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.saveCallNotesDisposition = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let callHistory = request.body;
                const smsApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes-disposition/save", "POST", callHistory, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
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
        this.callNotesList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let callHistory = request.body;
                const smsApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes/list", "POST", callHistory, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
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
exports.CampaignController = CampaignController;
