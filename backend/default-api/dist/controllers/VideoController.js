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
exports.VideoController = void 0;
const ResponseModel_1 = require("../base/ResponseModel");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const VideoApiService_1 = require("../services/VideoApiService");
const User_1 = __importDefault(require("../models/User"));
const BaseController_1 = __importDefault(require("./BaseController"));
const Company_1 = __importDefault(require("../models/Company"));
const SmsController_1 = require("./SmsController");
const CalendarApiService_1 = require("../services/CalendarApiService");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const NotificationApiService_1 = require("../services/NotificationApiService");
const axios_1 = __importDefault(require("axios"));
const WebhookModel_1 = __importDefault(require("../models/WebhookModel"));
const SocketApiService_1 = require("../services/SocketApiService");
const sequelize_1 = require("sequelize");
class VideoController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.saveMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r;
            try {
                const req = request.auth;
                const requestedData = request.body;
                requestedData.hostName = `${req === null || req === void 0 ? void 0 : req.first_name} ${req === null || req === void 0 ? void 0 : req.last_name}`;
                let returnResponse = yield CommonHelper_1.default.saveMeetingDetail(requestedData, req);
                let meetingId = (_b = (_a = returnResponse === null || returnResponse === void 0 ? void 0 : returnResponse.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.meetingId;
                let meetingName = (_f = (_e = (_d = (_c = returnResponse === null || returnResponse === void 0 ? void 0 : returnResponse.data) === null || _c === void 0 ? void 0 : _c.result) === null || _d === void 0 ? void 0 : _d.name) !== null && _e !== void 0 ? _e : requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) !== null && _f !== void 0 ? _f : "Meeting";
                let domain = req === null || req === void 0 ? void 0 : req.domain;
                let updatedMembers = (_h = (_g = returnResponse === null || returnResponse === void 0 ? void 0 : returnResponse.data) === null || _g === void 0 ? void 0 : _g.result) === null || _h === void 0 ? void 0 : _h.members;
                const responseMeetingType = String((_q = (_p = (_l = (_k = (_j = returnResponse === null || returnResponse === void 0 ? void 0 : returnResponse.data) === null || _j === void 0 ? void 0 : _j.result) === null || _k === void 0 ? void 0 : _k.meetingType) !== null && _l !== void 0 ? _l : (_o = (_m = returnResponse === null || returnResponse === void 0 ? void 0 : returnResponse.data) === null || _m === void 0 ? void 0 : _m.result) === null || _o === void 0 ? void 0 : _o.type) !== null && _p !== void 0 ? _p : requestedData === null || requestedData === void 0 ? void 0 : requestedData.meetingType) !== null && _q !== void 0 ? _q : "").trim().toUpperCase();
                const normalizedStatus = String(Array.isArray(requestedData === null || requestedData === void 0 ? void 0 : requestedData.status) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.status[0] : (requestedData === null || requestedData === void 0 ? void 0 : requestedData.status) || "").trim().toUpperCase();
                const isCancelRequest = [
                    "CANCEL",
                    "CANCELLED",
                    "CANCELED",
                ].includes(normalizedStatus);
                const isExistingMeetingRequest = responseMeetingType ? responseMeetingType !== "NEW" : Boolean(requestedData === null || requestedData === void 0 ? void 0 : requestedData.meetingId);
                if (isCancelRequest) {
                    this.sendMeetingNotification(updatedMembers, meetingId, meetingName, domain, `The ${meetingName} meeting has been cancelled. Updates will be shared if it is rescheduled.`, req.company_uuid, {
                        forceAll: true,
                        notificationType: "meeting_cancel",
                        emailSubject: "Meeting cancelled",
                        emailBody: "MEETING_CANCEL_NOTIFICATION",
                    }, request);
                    return response.status(200).json(returnResponse);
                }
                else {
                    let desc = isExistingMeetingRequest
                        ? `The ${meetingName} meeting has been updated. Please review the updated schedule.`
                        : `The ${meetingName} meeting has been created. Please review the meeting details.`;
                    this.sendMeetingNotification(updatedMembers, meetingId, meetingName, domain, desc, req.company_uuid, {
                        forceAll: true,
                        notificationType: "meeting_update",
                        emailSubject: "Meeting Notification",
                        emailBody: "MEETING_UPDATE_NOTIFICATION",
                    }, request);
                }
                const inviteMembers = (_r = requestedData === null || requestedData === void 0 ? void 0 : requestedData.queueMembers) !== null && _r !== void 0 ? _r : requestedData === null || requestedData === void 0 ? void 0 : requestedData.members;
                if (inviteMembers === null || inviteMembers === void 0 ? void 0 : inviteMembers.length) {
                    this.sendMeetingNotification(inviteMembers, meetingId, meetingName, domain, `You have been invited to join the meeting "${meetingName}".`, req.company_uuid, {}, request);
                }
                return response.status(200).json(returnResponse);
            }
            catch (error) {
                console.error("VideoController ~ error:", error);
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.getMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const queryParams = request.query;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/listing", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.getMeetingDetail = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const queryParams = request.params;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/detail/${queryParams === null || queryParams === void 0 ? void 0 : queryParams.meetingId}`, "POST", requestedData);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.validateMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            try {
                const req = request.auth;
                let requestedData = request.body;
                const { token } = requestedData;
                const jwtSecret = process.env.JWT_SECRET;
                if (token) {
                    const decoded = jsonwebtoken_1.default.verify(token, jwtSecret, (err, data) => {
                        if (err) {
                            return {
                                message: "Invalid Token!",
                            };
                        }
                        return data;
                    });
                    if (decoded.message) {
                        return response.status(401).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "Invalid Token!",
                            },
                        }));
                    }
                    const { uuid } = decoded;
                    const user = yield User_1.default.findOne({ where: { uuid } });
                    if (!user) {
                        return response.status(401).json({
                            message: "Un-authenticate or deleted User",
                        });
                    }
                    const userDetail = Object.assign(Object.assign({}, user.toJSON()), ((_b = (_a = user.toJSON()) === null || _a === void 0 ? void 0 : _a.company) !== null && _b !== void 0 ? _b : {}));
                    requestedData.userDetail = userDetail;
                }
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/validate`, "POST", requestedData, req);
                let company_id = (_e = (_d = (_c = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.companyId;
                if (company_id) {
                    const getCompany = yield Company_1.default.findOne({
                        where: { uuid: company_id },
                        attributes: ["plan_features"],
                    });
                    if (getCompany) {
                        videoApiResponse.data.data.result.videoFeatures =
                            (_g = (_f = getCompany === null || getCompany === void 0 ? void 0 : getCompany.plan_features) === null || _f === void 0 ? void 0 : _f.plan_features) === null || _g === void 0 ? void 0 : _g.video;
                    }
                    /*MCM_LICENSING_SEAT_FEATURES_V1 a member of this company gets their seat plan's video */
                    if (getCompany && require("../helpers/licensing/seatPlan").mode() !== "off") {
                        videoApiResponse.data.data.result.videoFeatures = yield require("../helpers/licensing/seatPlan").videoFeatures(request.auth || requestedData.userDetail, company_id, videoApiResponse.data.data.result.videoFeatures);
                    }
                }
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.validateMeetingPassword = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/validate/password`, "POST", requestedData, req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.validateMeetingLegacy = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            try {
                const req = request.auth;
                let requestedData = request.body;
                const { token } = requestedData;
                const jwtSecret = process.env.JWT_SECRET;
                if (token) {
                    const decoded = jsonwebtoken_1.default.verify(token, jwtSecret, (err, data) => {
                        if (err) {
                            return {
                                message: "Invalid Token!",
                            };
                        }
                        return data;
                    });
                    if (decoded.message) {
                        return response.status(401).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "Invalid Token!",
                            },
                        }));
                    }
                    const { uuid } = decoded;
                    const user = yield User_1.default.findOne({ where: { uuid } });
                    if (!user) {
                        return response.status(401).json({
                            message: "Un-authenticate or deleted User",
                        });
                    }
                    const userDetail = Object.assign(Object.assign({}, user.toJSON()), ((_b = (_a = user.toJSON()) === null || _a === void 0 ? void 0 : _a.company) !== null && _b !== void 0 ? _b : {}));
                    requestedData.userDetail = userDetail;
                }
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/validate`, "POST", requestedData, req);
                let company_id = (_e = (_d = (_c = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.companyId;
                if (company_id) {
                    const getCompany = yield Company_1.default.findOne({
                        where: { uuid: company_id },
                        attributes: ["plan_features"],
                    });
                    if (getCompany) {
                        videoApiResponse.data.data.result.videoFeatures =
                            (_g = (_f = getCompany === null || getCompany === void 0 ? void 0 : getCompany.plan_features) === null || _f === void 0 ? void 0 : _f.plan_features) === null || _g === void 0 ? void 0 : _g.video;
                    }
                    /*MCM_LICENSING_SEAT_FEATURES_V1 a member of this company gets their seat plan's video */
                    if (getCompany && require("../helpers/licensing/seatPlan").mode() !== "off") {
                        videoApiResponse.data.data.result.videoFeatures = yield require("../helpers/licensing/seatPlan").videoFeatures(request.auth || requestedData.userDetail, company_id, videoApiResponse.data.data.result.videoFeatures);
                    }
                }
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.sendMeetingInvites = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const req = request.auth;
                const requestedData = request.body;
                const requestedMembers = Array.isArray(requestedData === null || requestedData === void 0 ? void 0 : requestedData.members)
                    ? requestedData.members
                    : [];
                const memberEmails = [
                    ...new Set(requestedMembers
                        .map((member) => { var _a; return String((_a = member === null || member === void 0 ? void 0 : member.email) !== null && _a !== void 0 ? _a : "").trim(); })
                        .filter(Boolean)),
                ];
                const existingUsers = memberEmails.length
                    ? yield User_1.default.findAll({
                        where: { email: { [sequelize_1.Op.in]: memberEmails } },
                        attributes: ["uuid", "first_name", "last_name", "email"],
                    })
                    : [];
                const usersByEmail = new Map(existingUsers.map((user) => {
                    var _a;
                    return [
                        String((_a = user === null || user === void 0 ? void 0 : user.email) !== null && _a !== void 0 ? _a : "").trim().toLowerCase(),
                        user,
                    ];
                }));
                for (let member of requestedMembers) {
                    const userExist = usersByEmail.get(String((_a = member === null || member === void 0 ? void 0 : member.email) !== null && _a !== void 0 ? _a : "").trim().toLowerCase());
                    if (userExist) {
                        member.user_uuid = userExist === null || userExist === void 0 ? void 0 : userExist.uuid;
                        member.name = `${userExist === null || userExist === void 0 ? void 0 : userExist.first_name} ${userExist === null || userExist === void 0 ? void 0 : userExist.last_name}`;
                    }
                }
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/send-invite", "POST", requestedData, // Data if it's a POST request
                req);
                if (((_b = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _b === void 0 ? void 0 : _b.success) == true) {
                    let members = (_e = (_d = (_c = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.members;
                    let meetingId = requestedData === null || requestedData === void 0 ? void 0 : requestedData.meetingId;
                    let meetingName = (_h = (_g = (_f = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result) === null || _h === void 0 ? void 0 : _h.name;
                    let domain = req === null || req === void 0 ? void 0 : req.domain;
                    let description = `You have been invited to join the meeting "${meetingName}".`;
                    if (members === null || members === void 0 ? void 0 : members.length) {
                        void this.sendMeetingNotification(members, meetingId, meetingName, domain, description, req.company_uuid, {}, request).catch((error) => {
                            console.error("VideoController ~ sendMeetingInvites ~ sendMeetingNotification error:", error);
                        });
                    }
                }
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.removeMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let videoApiResponse = yield VideoController.removeMeeting(request);
                return response.status(200).json(videoApiResponse);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.videoRecordingWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const requestedData = request.body;
                // TODO: Need to check and verify user data is correct or not
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/save-recording", "POST", requestedData);
                return response.status(200).json(videoApiResponse.data);
                // return response.status(200).json({status: true, message: 'work in process'});
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.videoRecordingList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/recording-list", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.getMeetingSummary = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/summary", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.endOngoingMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/end", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.generatePrivateMeetingLink = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/generate-private-link", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.getPrivateMeetingLink = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/permanent-link", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.getCalendarMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const queryParams = request.query;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/calendar", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.saveAccessToken = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const req = request.auth;
                const requestedData = request.body;
                let calendarEventPayload = Object.assign({}, requestedData);
                if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) === "google") {
                    calendarEventPayload.type = "google";
                    calendarEventPayload.googleCode = requestedData === null || requestedData === void 0 ? void 0 : requestedData.token;
                }
                else if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) === "outlook") {
                    calendarEventPayload.type = "outlook";
                    calendarEventPayload.outlookCode = requestedData === null || requestedData === void 0 ? void 0 : requestedData.token;
                }
                let calendarServiceResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/access/token", "POST", calendarEventPayload, req);
                if ((_b = (_a = calendarServiceResponse === null || calendarServiceResponse === void 0 ? void 0 : calendarServiceResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) {
                    requestedData.token =
                        (requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) === "google"
                            ? (_e = (_d = (_c = calendarServiceResponse === null || calendarServiceResponse === void 0 ? void 0 : calendarServiceResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.googleAccessToken
                            : (_h = (_g = (_f = calendarServiceResponse === null || calendarServiceResponse === void 0 ? void 0 : calendarServiceResponse.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result) === null || _h === void 0 ? void 0 : _h.outlookAccessToken;
                }
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/save-access-token", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.getAccessToken = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/get-access-token", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.recordMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/record", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.hashDecodeUserInfo = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/hash/decode", "POST", requestedData);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.saveVideoFeedback = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/feedback/save", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.meetingSharedVideo = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/shared-video", "POST", requestedData, // Data if it's a POST request
                req);
                const senderName = [
                    (_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.senderUserDetail) === null || _a === void 0 ? void 0 : _a.firstName,
                    (_b = requestedData === null || requestedData === void 0 ? void 0 : requestedData.senderUserDetail) === null || _b === void 0 ? void 0 : _b.lastName,
                ].filter(Boolean).join(" ").trim() || "Someone";
                const sharedVideoPayload = {
                    meetingId: requestedData === null || requestedData === void 0 ? void 0 : requestedData.meetingId,
                    videoRecordingId: requestedData === null || requestedData === void 0 ? void 0 : requestedData.videoRecordingId,
                };
                const sharedVideoDescription = `${senderName} has shared a recording with you.`;
                const receiverIds = Array.isArray(requestedData === null || requestedData === void 0 ? void 0 : requestedData.recevierId)
                    ? requestedData.recevierId.filter(Boolean)
                    : [];
                const users = receiverIds.length
                    ? yield User_1.default.findAll({
                        attributes: ['email', 'caller_id', 'extension', 'company_uuid'],
                        where: { uuid: { [sequelize_1.Op.in]: receiverIds } },
                        include: [
                            {
                                model: Company_1.default,
                                as: "company",
                                attributes: ['db_name'],
                                required: true
                            }
                        ]
                    })
                    : [];
                //
                for (let user of users) {
                    const domain = (_c = user === null || user === void 0 ? void 0 : user.company) === null || _c === void 0 ? void 0 : _c.db_name.replace("mcm_", "").concat((_d = process.env.DOMAIN_SUFFIX) !== null && _d !== void 0 ? _d : "").replace("@", ".");
                    let notificationPayloadData = {
                        type: 'recording_shared',
                        email_notification: null,
                        socket_notification: {
                            data: {
                                domain: domain,
                                extension: user === null || user === void 0 ? void 0 : user.extension,
                                type: 'recording_shared',
                                from: 'INTERNAL',
                                didNumber: user === null || user === void 0 ? void 0 : user.caller_id,
                                time: new Date(),
                                description: sharedVideoDescription,
                                payload: sharedVideoPayload
                            }
                        },
                        sms_notification: null
                    };
                    SmsController_1.SmsController.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, request, (_f = (_e = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _e !== void 0 ? _e : req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _f !== void 0 ? _f : null);
                }
                //
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.meetingSharedVideoList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/shared-video-list", "GET", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
        this.leaveMeeting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/leave-meeting", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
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
    ongoingVideoStatus(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const requestedData = request.body;
                const body = (_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.body) === null || _a === void 0 ? void 0 : _a[0];
                if (!body || !body["room"]) {
                    return response.status(422).json({
                        success: false,
                        message: "Invalid request: 'room' not found in body",
                    });
                }
                const devUrl = process.env.DEV_API_URL;
                const env = process.env.ENVIRONMENT;
                const room = body["room"].slice(body["room"].indexOf("(") + 1, body["room"].indexOf("@"));
                const prefix = room.split("_")[0];
                if (env === "production") {
                    if (prefix === "qa") {
                        const apiResponse = yield axios_1.default.post(`${devUrl}/api/video/get-event`, requestedData, {
                            headers: {
                                Accept: "application/json",
                                "Content-Type": "application/json",
                            },
                            timeout: 10000,
                        });
                    }
                    else if (prefix === "live") {
                        yield VideoController.changeOngoingVideoStatus(requestedData);
                    }
                    else {
                    }
                }
                else if (env === "development") {
                    yield VideoController.changeOngoingVideoStatus(requestedData);
                }
                else {
                }
                return response.status(200).json({
                    status: "ok",
                    success: true,
                });
            }
            catch (error) {
                console.error("[ongoingVideoStatus] Error occurred:", error === null || error === void 0 ? void 0 : error.message);
                return response.status(500).send({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    },
                });
            }
        });
    }
    prosodyEvents(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const requestedData = request.body;
                const body = (_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.body) === null || _a === void 0 ? void 0 : _a[0];
                if (!body || !body["room"]) {
                    return response.status(422).json({
                        success: false,
                        message: "Invalid request: 'room' not found in body",
                    });
                }
                const room = body["room"].slice(body["room"].indexOf("(") + 1, body["room"].indexOf("@"));
                const prefix = room.split("_")[0];
                yield VideoController.changeOngoingVideoStatus(requestedData);
                return response.status(200).json({
                    status: "ok",
                    success: true,
                });
            }
            catch (error) {
                console.error("[ongoingVideoStatus] Error occurred:", error === null || error === void 0 ? void 0 : error.message);
                return response.status(500).send({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    },
                });
            }
        });
    }
    saveRecording(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const requestedData = request.body;
                /**Save webhook payload */
                yield WebhookModel_1.default.create({
                    response: JSON.stringify(requestedData),
                });
                /**Save webhook payload */
                requestedData.meetingId = (_a = requestedData.meetingId) === null || _a === void 0 ? void 0 : _a.replace(/^(dev_|qa_|live_)/, "");
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/save-recording", "POST", requestedData);
                return response.status(200).json({
                    status: "ok",
                    success: true,
                });
            }
            catch (error) {
                console.error("[ongoingVideoStatus] Error occurred:", error === null || error === void 0 ? void 0 : error.message);
                return response.status(500).send({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    },
                });
            }
        });
    }
    // public async ongoingVideoStatus(request: any, response: any) {
    //     try {
    //         const requestedData: any = request.body;
    //         const body = requestedData?.body[0];
    //         const devUrl = process.env.DEV_WEBSITE_URL;
    //         const env = process.env.ENVIRONMENT;
    //         const room = body['room'].slice(body['room'].indexOf('(') + 1, body['room'].indexOf('@'));
    //         const prefix = room.split('_')[0];
    //         if (env === 'production') {
    //             if (prefix === 'qa') {
    //                 const apiResponse: AxiosResponse<any> = await axios.post(
    //                     `${devUrl}/api/video/get-event`,
    //                     requestedData,
    //                     {
    //                         headers: {
    //                             Accept: "application/json",
    //                             "Content-Type": "application/json",
    //                         },
    //                         timeout: 10000,
    //                     }
    //                 )
    //             } else if (prefix === 'live') {
    //                 await Webhook.create({
    //                     response: JSON.stringify(requestedData)
    //                 });
    //             }
    //         } else if (env === 'development') {
    //             await Webhook.create({
    //                 response: JSON.stringify(requestedData)
    //             });
    //         }
    //         return response.status(200).json({
    //             status: "ok",
    //             success: true
    //         });
    //     } catch (error: any) {
    //         console.error("Error in ongoingVideoStatus:", error.message);
    //         return response.status(500).send({
    //             success: false,
    //             error: {
    //                 message: `${error?.message}`,
    //             },
    //         });
    //     }
    // }
    // public async ongoingVideoStatus(request: any, response: any) {
    //     try {
    //         const requestedData: any = request.body;
    //         const sendPayloadToWebhook = await Webhook.create({
    //             response: JSON.stringify(requestedData)
    //         });
    //         // const socketApiResponse = await SocketApiService.callSocketApi(
    //         //     "change-video-status", // Socket API endpoint
    //         //     "POST", // HTTP method
    //         //     requestedData
    //         // );
    //         const apiResponse: AxiosResponse<any> = await axios.post(
    //             `${process.env.QA_WEBSITE_URL}/api/video/get-event`,
    //             requestedData,
    //             {
    //                 headers: {
    //                     Accept: "application/json",
    //                     "Content-Type": "application/json",
    //                 },
    //                 timeout: 10000,
    //             }
    //         );
    //         return response.status(200).json({
    //             status: "Testing",
    //             success: true
    //         });
    //     } catch (error: any) {
    //         if (error instanceof VideoApiError) {
    //             return response.status(error.statusCode).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     error: {
    //                         message: error?.message,
    //                         service: error?.service
    //                     },
    //                 })
    //             );
    //         } else {
    //             return response.status(500).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     error: {
    //                         message: `${error?.message}`,
    //                     },
    //                 })
    //             );
    //         }
    //     }
    // }
    static removeMeeting(request) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const req = request.auth;
            const requestedData = request.body;
            const queryParams = request.params;
            const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/${queryParams === null || queryParams === void 0 ? void 0 : queryParams.meetingId}`, "DELETE", requestedData, // Data if it's a POST request
            req);
            let videoPayloadResponse = (_c = (_b = (_a = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) !== null && _c !== void 0 ? _c : null;
            // if (videoPayloadResponse) {
            //     let calendarEventPayload = {
            //         googleAccessToken: videoPayloadResponse?.googleAccessToken,
            //         outlookAccessToken: videoPayloadResponse?.outlookAccessToken,
            //         googleCalendarId: videoPayloadResponse?.googleCalendarId,
            //         googleEventId: videoPayloadResponse?.googleEventId,
            //         outlookCalendarId: videoPayloadResponse?.outlookCalendarId,
            //         outlookEventId: videoPayloadResponse?.outlookEventId,
            //         origin: requestedData?.origin,
            //     };
            //     await CalendarApiService.callCalendarApi(
            //         "calendar/event/delete",
            //         "POST",
            //         calendarEventPayload,
            //         req,
            //     );
            // }
            const controller = new VideoController();
            const deletedMeetingName = (_e = (_d = videoPayloadResponse === null || videoPayloadResponse === void 0 ? void 0 : videoPayloadResponse.name) !== null && _d !== void 0 ? _d : videoPayloadResponse === null || videoPayloadResponse === void 0 ? void 0 : videoPayloadResponse.meetingName) !== null && _e !== void 0 ? _e : "Meeting";
            yield controller.sendMeetingNotification(videoPayloadResponse === null || videoPayloadResponse === void 0 ? void 0 : videoPayloadResponse.members, queryParams === null || queryParams === void 0 ? void 0 : queryParams.meetingId, deletedMeetingName, req === null || req === void 0 ? void 0 : req.domain, `The ${deletedMeetingName} meeting has been deleted.`, req.company_uuid, {
                forceAll: true,
                notificationType: "meeting_delete",
                emailSubject: "Meeting deleted",
                emailBody: "MEETING_DELETE_NOTIFICATION",
            }, request);
            return true;
        });
    }
    sendNotificationTest(request) {
        return __awaiter(this, void 0, void 0, function* () {
            const req = request.auth;
            const requestedData = request.body;
            const queryParams = request.params;
            const notificationApiResponse = yield NotificationApiService_1.NotificationApiService.callNotificationApi("notification/send", "POST", requestedData, // Data if it's a POST request
            request.auth.user);
            return true;
        });
    }
    sendMeetingNotificationLegacy(members, meetingId, meetingName, domain, description, options, requestContext) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            if (members === null || members === void 0 ? void 0 : members.length) {
                const filteredMembers = (options === null || options === void 0 ? void 0 : options.forceAll)
                    ? members
                    : members.filter((member) => (member === null || member === void 0 ? void 0 : member.invitation_sent) !== true);
                const fallbackWebsiteUrl = domain && String(domain).trim() !== ""
                    ? String(domain).startsWith("http")
                        ? String(domain)
                        : `https://${String(domain)}`
                    : "";
                for (let member of filteredMembers) {
                    const getUser = yield User_1.default.findOne({
                        where: { email: member === null || member === void 0 ? void 0 : member.email },
                        attributes: [
                            "first_name",
                            "last_name",
                            "extension",
                            "caller_id",
                            "company_uuid",
                        ],
                    });
                    const getWebsiteUrl = (getUser === null || getUser === void 0 ? void 0 : getUser.company_uuid)
                        ? yield CommonHelper_1.default.getWebsiteUrl(getUser.company_uuid)
                        : fallbackWebsiteUrl;
                    const recipientName = String((_a = member === null || member === void 0 ? void 0 : member.name) !== null && _a !== void 0 ? _a : "").trim() ||
                        `${(_b = getUser === null || getUser === void 0 ? void 0 : getUser.first_name) !== null && _b !== void 0 ? _b : ""} ${(_c = getUser === null || getUser === void 0 ? void 0 : getUser.last_name) !== null && _c !== void 0 ? _c : ""}`.trim() ||
                        "there";
                    let meetingLink = `${getWebsiteUrl}/video-meet?meetCode=${meetingId}&hash=${member === null || member === void 0 ? void 0 : member.hash}`;
                    let notificationPayloadData = {
                        type: (_d = options === null || options === void 0 ? void 0 : options.notificationType) !== null && _d !== void 0 ? _d : "meeting_invite",
                        email_notification: {
                            subject: (_e = options === null || options === void 0 ? void 0 : options.emailSubject) !== null && _e !== void 0 ? _e : "Video meeting link",
                            body: (_f = options === null || options === void 0 ? void 0 : options.emailBody) !== null && _f !== void 0 ? _f : "MEETING_INVITE_NOTIFICATION",
                            template: (_g = options === null || options === void 0 ? void 0 : options.emailUseTemplate) !== null && _g !== void 0 ? _g : true,
                            data: {
                                meeting_name: meetingName,
                                meeting_id: meetingId,
                                name: recipientName,
                                url: meetingLink,
                            },
                        },
                        // socket_notification: null,
                        socket_notification: {
                            data: {
                                domain: domain,
                                extension: getUser === null || getUser === void 0 ? void 0 : getUser.extension,
                                type: (_h = options === null || options === void 0 ? void 0 : options.notificationType) !== null && _h !== void 0 ? _h : "meeting_invite",
                                meeting_id: meetingId,
                                from: "INTERNAL",
                                didNumber: getUser === null || getUser === void 0 ? void 0 : getUser.caller_id,
                                time: new Date(),
                                // description: `You have been invited to join the meeting "${meetingName}".`
                                description: description,
                            },
                        },
                        sms_notification: null,
                    };
                    yield SmsController_1.SmsController.sendNotification(notificationPayloadData, member === null || member === void 0 ? void 0 : member.email, null, requestContext !== null && requestContext !== void 0 ? requestContext : null, (_j = getUser === null || getUser === void 0 ? void 0 : getUser.company_uuid) !== null && _j !== void 0 ? _j : null);
                }
            }
        });
    }
    sendMeetingNotification(members, meetingId, meetingName, domain, description, company_uuid, options, requestContext) {
        return __awaiter(this, void 0, void 0, function* () {
            if (members === null || members === void 0 ? void 0 : members.length) {
                const filteredMembers = (options === null || options === void 0 ? void 0 : options.forceAll)
                    ? members
                    : members.filter((member) => (member === null || member === void 0 ? void 0 : member.invitation_sent) !== true);
                const getWebsiteUrl = yield CommonHelper_1.default.getWebsiteUrl(company_uuid);
                const memberEmails = [
                    ...new Set(filteredMembers
                        .map((member) => { var _a; return String((_a = member === null || member === void 0 ? void 0 : member.email) !== null && _a !== void 0 ? _a : "").trim(); })
                        .filter(Boolean)),
                ];
                const users = memberEmails.length
                    ? yield User_1.default.findAll({
                        where: { email: { [sequelize_1.Op.in]: memberEmails } },
                        attributes: [
                            "first_name",
                            "last_name",
                            "extension",
                            "caller_id",
                            "company_uuid",
                            "email",
                        ],
                    })
                    : [];
                const usersByEmail = new Map(users.map((user) => {
                    var _a;
                    return [
                        String((_a = user === null || user === void 0 ? void 0 : user.email) !== null && _a !== void 0 ? _a : "").trim().toLowerCase(),
                        user,
                    ];
                }));
                yield Promise.allSettled(filteredMembers.map((member) => __awaiter(this, void 0, void 0, function* () {
                    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
                    const getUser = usersByEmail.get(String((_a = member === null || member === void 0 ? void 0 : member.email) !== null && _a !== void 0 ? _a : "").trim().toLowerCase());
                    const recipientName = String((_b = member === null || member === void 0 ? void 0 : member.name) !== null && _b !== void 0 ? _b : "").trim() || `${(_c = getUser === null || getUser === void 0 ? void 0 : getUser.first_name) !== null && _c !== void 0 ? _c : ""} ${(_d = getUser === null || getUser === void 0 ? void 0 : getUser.last_name) !== null && _d !== void 0 ? _d : ""}`.trim() || "there";
                    let meetingLink = `${getWebsiteUrl}/video-meet?meetCode=${meetingId}&hash=${member === null || member === void 0 ? void 0 : member.hash}`;
                    let notificationPayloadData = {
                        type: (_e = options === null || options === void 0 ? void 0 : options.notificationType) !== null && _e !== void 0 ? _e : "meeting_invite",
                        email_notification: {
                            subject: (_f = options === null || options === void 0 ? void 0 : options.emailSubject) !== null && _f !== void 0 ? _f : "Video meeting link",
                            body: (_g = options === null || options === void 0 ? void 0 : options.emailBody) !== null && _g !== void 0 ? _g : "MEETING_INVITE_NOTIFICATION",
                            template: (_h = options === null || options === void 0 ? void 0 : options.emailUseTemplate) !== null && _h !== void 0 ? _h : true,
                            data: {
                                name: recipientName,
                                meeting_name: meetingName,
                                meeting_id: meetingId,
                                url: meetingLink,
                            },
                        },
                        // socket_notification: null,
                        socket_notification: {
                            data: {
                                domain: domain,
                                extension: getUser === null || getUser === void 0 ? void 0 : getUser.extension,
                                type: (_j = options === null || options === void 0 ? void 0 : options.notificationType) !== null && _j !== void 0 ? _j : "meeting_invite",
                                meeting_id: meetingId,
                                from: "INTERNAL",
                                didNumber: getUser === null || getUser === void 0 ? void 0 : getUser.caller_id,
                                time: new Date(),
                                // description: `You have been invited to join the meeting "${meetingName}".`
                                description: description,
                            },
                        },
                        sms_notification: null,
                    };
                    yield SmsController_1.SmsController.sendNotification(notificationPayloadData, member === null || member === void 0 ? void 0 : member.email, null, requestContext !== null && requestContext !== void 0 ? requestContext : null, company_uuid !== null && company_uuid !== void 0 ? company_uuid : null);
                })));
            }
        });
    }
    static changeOngoingVideoStatus(requestedData) {
        return __awaiter(this, void 0, void 0, function* () {
            /**Save webhook payload */
            yield WebhookModel_1.default.create({
                response: JSON.stringify(requestedData),
            });
            /**Save webhook payload */
            /**Call socket-api to manage status  */
            const socketApiResponse = yield SocketApiService_1.SocketApiService.callSocketApi("change-video-status", // Socket API endpoint
            "POST", // HTTP method
            requestedData);
            /**Call socket-api to manage status  */
            return socketApiResponse;
        });
    }
}
exports.VideoController = VideoController;
