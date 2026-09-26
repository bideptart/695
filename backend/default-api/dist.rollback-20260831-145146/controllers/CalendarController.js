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
exports.CalendarController = void 0;
const ResponseModel_1 = require("../base/ResponseModel");
const BaseController_1 = require("../base/BaseController");
const CalendarApiService_1 = require("../services/CalendarApiService");
const VideoApiService_1 = require("../services/VideoApiService");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const moment_1 = __importDefault(require("moment"));
const User_1 = __importDefault(require("../models/User"));
const Company_1 = __importDefault(require("../models/Company"));
const sequelize_1 = require("sequelize");
const SmsController_1 = require("./SmsController");
class CalendarController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.appendIntegrationDetails = (payload, auth, request) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const requestData = payload && typeof payload === "object" ? payload : {};
            const companyUuid = String((_b = (_a = auth === null || auth === void 0 ? void 0 : auth.company_uuid) !== null && _a !== void 0 ? _a : requestData === null || requestData === void 0 ? void 0 : requestData.company_uuid) !== null && _b !== void 0 ? _b : "").trim();
            const websiteUuid = String((_d = (_c = auth === null || auth === void 0 ? void 0 : auth.website_uuid) !== null && _c !== void 0 ? _c : requestData === null || requestData === void 0 ? void 0 : requestData.website_uuid) !== null && _d !== void 0 ? _d : "").trim();
            const requestOriginHeader = (_e = request === null || request === void 0 ? void 0 : request.headers) === null || _e === void 0 ? void 0 : _e.origin;
            const requestRefererHeader = (_f = request === null || request === void 0 ? void 0 : request.headers) === null || _f === void 0 ? void 0 : _f.referer;
            const origin = Array.isArray(requestOriginHeader) ? requestOriginHeader[0] : requestOriginHeader;
            const referer = Array.isArray(requestRefererHeader) ? requestRefererHeader[0] : requestRefererHeader;
            let googleDetails = null;
            let azureDetails = null;
            let callbackUrl = null;
            try {
                if (origin) {
                    const parsedOrigin = new URL(origin);
                    callbackUrl = `${parsedOrigin.protocol}//${parsedOrigin.host}/calendar`;
                }
                else if (referer) {
                    const parsedReferer = new URL(referer);
                    callbackUrl = `${parsedReferer.protocol}//${parsedReferer.host}/calendar`;
                }
            }
            catch (error) {
                callbackUrl = null;
            }
            if (companyUuid || websiteUuid) {
                [googleDetails, azureDetails] = yield Promise.all([
                    CommonHelper_1.default.getGoogleDetails(companyUuid || null, websiteUuid || null),
                    CommonHelper_1.default.getAzureDetails(companyUuid || null, websiteUuid || null),
                ]);
            }
            return Object.assign(Object.assign({}, requestData), { google_details: googleDetails, azure_details: azureDetails, callback_url: (_g = requestData === null || requestData === void 0 ? void 0 : requestData.callback_url) !== null && _g !== void 0 ? _g : callbackUrl });
        });
        this.connectCalendar = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let calendar = request.body;
                calendar = yield this.appendIntegrationDetails(calendar, req, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/connect", "POST", calendar, // Data if it's a POST request
                req);
                calendarApiResponse.rerequest = calendar;
                return response.status(200).json(calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.disconnectCalendar = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const req = request.auth;
                let calendar = request.body;
                calendar = yield this.appendIntegrationDetails(calendar, req, request);
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/calendar/tokens", "POST", {}, req);
                if ((_b = (_a = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) {
                    if (calendar.type === 'google') {
                        calendar.googleAccessToken = (_e = (_d = (_c = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.google;
                    }
                    else if (calendar.type === 'outlook') {
                        calendar.outlookAccessToken = (_h = (_g = (_f = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result) === null || _h === void 0 ? void 0 : _h.outlook;
                    }
                    yield VideoApiService_1.VideoApiService.callVideoApi("meeting/save-access-token", "POST", {
                        type: calendar.type,
                        token: null
                    }, req);
                    yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/disconnect", "POST", calendar, req);
                }
                return response.status(200).json(true);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.saveAccessToken = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let calendar = request.body;
                calendar = yield this.appendIntegrationDetails(calendar, req, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/save-access-token", "POST", calendar, // Data if it's a POST request
                req);
                calendarApiResponse.rerequest = calendar;
                return response.status(200).json(calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.saveCalendarEventTask = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7;
            try {
                const req = request.auth;
                const requestedData = request.body;
                const requestDomain = String((_a = req === null || req === void 0 ? void 0 : req.domain) !== null && _a !== void 0 ? _a : '').trim();
                let companyDbName = '';
                if (!requestDomain && (req === null || req === void 0 ? void 0 : req.company_uuid)) {
                    const companyData = yield Company_1.default.findOne({
                        attributes: ["db_name"],
                        where: { uuid: req.company_uuid },
                        raw: true,
                    });
                    companyDbName = String((_b = companyData === null || companyData === void 0 ? void 0 : companyData.db_name) !== null && _b !== void 0 ? _b : '').trim();
                }
                const derivedDomain = companyDbName ? companyDbName.replace("mcm_", "").concat((_c = process.env.DOMAIN_SUFFIX) !== null && _c !== void 0 ? _c : "").replace("@", ".") : "";
                const notificationDomain = requestDomain || derivedDomain;
                const requestMembers = Array.isArray(requestedData === null || requestedData === void 0 ? void 0 : requestedData.members) ? requestedData.members : [];
                let normalizedMembers = requestMembers;
                if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.mode) === 'AI') {
                    const aiModeMembers = (req === null || req === void 0 ? void 0 : req.email)
                        ? [{
                                email: req === null || req === void 0 ? void 0 : req.email,
                                name: `${(_d = req === null || req === void 0 ? void 0 : req.first_name) !== null && _d !== void 0 ? _d : ''} ${(_e = req === null || req === void 0 ? void 0 : req.last_name) !== null && _e !== void 0 ? _e : ''}`.trim(),
                                type: 'USER',
                                user_uuid: req === null || req === void 0 ? void 0 : req.uuid,
                                invitation_sent: false
                            }]
                        : [];
                    const mergedMembers = [...requestMembers, ...aiModeMembers];
                    normalizedMembers = [];
                    const seenMemberEmails = new Set();
                    for (const member of mergedMembers) {
                        const memberEmail = String((_f = member === null || member === void 0 ? void 0 : member.email) !== null && _f !== void 0 ? _f : '').trim().toLowerCase();
                        if (!memberEmail || seenMemberEmails.has(memberEmail)) {
                            continue;
                        }
                        seenMemberEmails.add(memberEmail);
                        normalizedMembers.push(Object.assign(Object.assign({}, member), { email: String((_g = member === null || member === void 0 ? void 0 : member.email) !== null && _g !== void 0 ? _g : '').trim() }));
                    }
                }
                requestedData.hostName = `${req === null || req === void 0 ? void 0 : req.first_name} ${req === null || req === void 0 ? void 0 : req.last_name}`;
                let returnResponse;
                let videoPayloadResponse;
                let startTimeUtc = yield CommonHelper_1.default.toUtcConversion(requestedData === null || requestedData === void 0 ? void 0 : requestedData.startTime, requestedData === null || requestedData === void 0 ? void 0 : requestedData.timezone);
                let endTimeUtc = yield CommonHelper_1.default.toUtcConversion(requestedData === null || requestedData === void 0 ? void 0 : requestedData.endTime, requestedData === null || requestedData === void 0 ? void 0 : requestedData.timezone);
                let eventTicketPayload = {
                    referenceId: requestedData === null || requestedData === void 0 ? void 0 : requestedData.referenceId,
                    name: requestedData === null || requestedData === void 0 ? void 0 : requestedData.name,
                    timeRange: requestedData === null || requestedData === void 0 ? void 0 : requestedData.duration,
                    startTime: startTimeUtc,
                    startTimeLocal: requestedData === null || requestedData === void 0 ? void 0 : requestedData.startTime,
                    description: requestedData === null || requestedData === void 0 ? void 0 : requestedData.description,
                    category: requestedData === null || requestedData === void 0 ? void 0 : requestedData.category,
                    mode: requestedData === null || requestedData === void 0 ? void 0 : requestedData.mode,
                    callerId: (_h = requestedData === null || requestedData === void 0 ? void 0 : requestedData.callerId) !== null && _h !== void 0 ? _h : req === null || req === void 0 ? void 0 : req.caller_id,
                    number: (_j = requestedData === null || requestedData === void 0 ? void 0 : requestedData.number) !== null && _j !== void 0 ? _j : null,
                    didNumber: (_k = requestedData === null || requestedData === void 0 ? void 0 : requestedData.didNumber) !== null && _k !== void 0 ? _k : null,
                    sipCallId: (_l = requestedData === null || requestedData === void 0 ? void 0 : requestedData.sipCallId) !== null && _l !== void 0 ? _l : null,
                    source: requestedData === null || requestedData === void 0 ? void 0 : requestedData.source,
                    contactId: requestedData === null || requestedData === void 0 ? void 0 : requestedData.contactId,
                    reminder: requestedData === null || requestedData === void 0 ? void 0 : requestedData.reminder,
                    reminderStatus: requestedData === null || requestedData === void 0 ? void 0 : requestedData.reminderStatus,
                    reminderMode: requestedData === null || requestedData === void 0 ? void 0 : requestedData.reminderMode,
                    members: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.mode) === 'AI' ? [] : normalizedMembers,
                    timezone: requestedData === null || requestedData === void 0 ? void 0 : requestedData.timezone,
                    duration: requestedData === null || requestedData === void 0 ? void 0 : requestedData.duration,
                    requestStatus: requestedData === null || requestedData === void 0 ? void 0 : requestedData.requestStatus,
                    details: requestedData === null || requestedData === void 0 ? void 0 : requestedData.details
                };
                if (requestedData === null || requestedData === void 0 ? void 0 : requestedData.eventTaskId) {
                    eventTicketPayload.eventTaskId = requestedData === null || requestedData === void 0 ? void 0 : requestedData.eventTaskId;
                }
                const emails = normalizedMembers.map((m) => m.email);
                const existingUsers = yield User_1.default.findAll({
                    where: { email: { [sequelize_1.Op.in]: emails } }
                });
                const userMap = new Map(existingUsers.map(u => [u.email, u.uuid]));
                for (let member of normalizedMembers) {
                    if (userMap.has(member.email)) {
                        member.user_uuid = userMap.get(member.email);
                    }
                }
                if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.category) === 'EVENT') {
                    eventTicketPayload.endTime = (0, moment_1.default)(eventTicketPayload === null || eventTicketPayload === void 0 ? void 0 : eventTicketPayload.startTime).add(requestedData === null || requestedData === void 0 ? void 0 : requestedData.duration, "minutes").toDate();
                }
                eventTicketPayload = yield this.appendIntegrationDetails(eventTicketPayload, req, request);
                const eventTicketSaveResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/save", "POST", eventTicketPayload, req);
                const eventTaskResult = (_o = (_m = eventTicketSaveResponse === null || eventTicketSaveResponse === void 0 ? void 0 : eventTicketSaveResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.result;
                const reminderModes = Array.isArray(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.reminderMode) ? eventTaskResult.reminderMode : [];
                const hasNotificationReminder = reminderModes.some((mode) => String(mode).toUpperCase() === 'NOTIFICATION');
                const hasEmailReminder = reminderModes.some((mode) => String(mode).toUpperCase() === 'EMAIL');
                if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.category) === 'TASK' && (hasNotificationReminder || hasEmailReminder)) {
                    const assignedMembers = Array.isArray(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.assignTo) && ((_p = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.assignTo) === null || _p === void 0 ? void 0 : _p.length)
                        ? eventTaskResult.assignTo
                        : normalizedMembers;
                    const memberEmails = assignedMembers.map((member) => member === null || member === void 0 ? void 0 : member.email).filter((email) => Boolean(email));
                    const membersWithProfile = memberEmails.length
                        ? yield User_1.default.findAll({
                            attributes: ['email', 'extension', 'caller_id'],
                            where: {
                                email: {
                                    [sequelize_1.Op.in]: memberEmails
                                }
                            },
                            raw: true
                        })
                        : [];
                    const memberProfileMap = new Map(membersWithProfile.map((member) => [member === null || member === void 0 ? void 0 : member.email, member]));
                    const taskName = (_r = (_q = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.name) !== null && _q !== void 0 ? _q : requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) !== null && _r !== void 0 ? _r : 'Task';
                    const taskDate = (eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime)
                        ? (0, moment_1.default)(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime).format('YYYY-MM-DD HH:mm:ss')
                        : '';
                    const taskStartUtc = (eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime)
                        ? ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.mode) === 'AI'
                            ? (0, moment_1.default)(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime).format('YYYY-MM-DD HH:mm:ss')
                            : eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime)
                        : null;
                    const isTaskUpdate = Boolean(requestedData === null || requestedData === void 0 ? void 0 : requestedData.eventTaskId);
                    const notificationDescription = isTaskUpdate
                        ? (taskDate ? `Your assigned task "${taskName}" has been updated. Task date: ${taskDate}` : `Your assigned task "${taskName}" has been updated.`)
                        : (taskDate ? `"${taskName}" task assigned to you. Task date: ${taskDate}` : `"${taskName}" task assigned to you`);
                    const taskEmailSubject = isTaskUpdate ? 'Task Updated' : 'Task Assigned';
                    for (const member of assignedMembers) {
                        if (!(member === null || member === void 0 ? void 0 : member.email)) {
                            continue;
                        }
                        const memberProfile = memberProfileMap.get(member === null || member === void 0 ? void 0 : member.email);
                        const notificationPayloadData = {
                            type: 'calendar_task',
                            email_notification: hasEmailReminder
                                ? {
                                    subject: taskEmailSubject,
                                    body: 'TASK_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        name: taskName,
                                        description: notificationDescription,
                                        startUtc: taskStartUtc,
                                        status: (_s = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.status) !== null && _s !== void 0 ? _s : null,
                                        support_email: (_t = process.env.SUPPORT_EMAIL) !== null && _t !== void 0 ? _t : "support@example.com",
                                        year: new Date().getFullYear()
                                    }
                                }
                                : null,
                            socket_notification: hasNotificationReminder
                                ? {
                                    data: {
                                        domain: notificationDomain,
                                        extension: (_u = memberProfile === null || memberProfile === void 0 ? void 0 : memberProfile.extension) !== null && _u !== void 0 ? _u : req === null || req === void 0 ? void 0 : req.extension,
                                        type: 'calendar_task',
                                        from: 'INTERNAL',
                                        didNumber: (_v = memberProfile === null || memberProfile === void 0 ? void 0 : memberProfile.caller_id) !== null && _v !== void 0 ? _v : req === null || req === void 0 ? void 0 : req.caller_id,
                                        time: new Date(),
                                        description: notificationDescription,
                                        category: (_w = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.category) !== null && _w !== void 0 ? _w : null,
                                        startUtc: taskStartUtc,
                                        eventTaskId: (_y = (_x = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult._id) !== null && _x !== void 0 ? _x : requestedData === null || requestedData === void 0 ? void 0 : requestedData.eventTaskId) !== null && _y !== void 0 ? _y : null
                                    }
                                }
                                : null,
                            sms_notification: null
                        };
                        yield SmsController_1.SmsController.sendNotification(notificationPayloadData, member === null || member === void 0 ? void 0 : member.email, null, request, (_z = req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _z !== void 0 ? _z : null);
                    }
                }
                if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.requestStatus) === 'CALLBACK_SCHEDULED') {
                    let notificationPayloadData = {
                        type: 'campaign_callback_scheduled',
                        email_notification: {
                            subject: 'Callback Rescheduled',
                            body: 'CAMPAIGN_CALLBACK_SCHEDULED_NOTIFICATION',
                            template: true,
                            data: {
                                name: `${req.first_name} ${req.last_name}`,
                                didNumber: req === null || req === void 0 ? void 0 : req.caller_id,
                                startUtc: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.mode) === 'AI' ? (0, moment_1.default)(startTimeUtc).format('YYYY-MM-DD HH:mm:ss') : startTimeUtc,
                                contactName: (_0 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.details) === null || _0 === void 0 ? void 0 : _0.contactName,
                                contactPhone: (_1 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.details) === null || _1 === void 0 ? void 0 : _1.contactPhone
                            }
                        },
                        socket_notification: {
                            data: {
                                domain: notificationDomain,
                                extension: req === null || req === void 0 ? void 0 : req.extension,
                                type: 'campaign_callback_scheduled',
                                from: 'INTERNAL',
                                didNumber: req === null || req === void 0 ? void 0 : req.caller_id,
                                category: requestedData === null || requestedData === void 0 ? void 0 : requestedData.category,
                                meetingId: (_2 = videoPayloadResponse === null || videoPayloadResponse === void 0 ? void 0 : videoPayloadResponse.data) === null || _2 === void 0 ? void 0 : _2.result.meetingId,
                                startUtc: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.mode) === 'AI' ? (0, moment_1.default)(startTimeUtc).format('YYYY-MM-DD HH:mm:ss') : startTimeUtc,
                                endUtc: endTimeUtc,
                                time: new Date(),
                                description: `You have a scheduled call with ${(_3 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.details) === null || _3 === void 0 ? void 0 : _3.contactName}/${(_4 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.details) === null || _4 === void 0 ? void 0 : _4.contactPhone} at ${requestedData === null || requestedData === void 0 ? void 0 : requestedData.startTime}`,
                                eventTaskId: (_6 = (_5 = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult._id) !== null && _5 !== void 0 ? _5 : requestedData === null || requestedData === void 0 ? void 0 : requestedData.eventTaskId) !== null && _6 !== void 0 ? _6 : null
                            }
                        },
                        // sms_notification: {
                        //     data: {
                        //         body: `You have a scheduled call with ${requestedData?.details?.contactName}/${requestedData?.details?.contactPhone} at ${requestedData?.startTime}`
                        //     }
                        // }
                    };
                    yield SmsController_1.SmsController.sendNotification(notificationPayloadData, req === null || req === void 0 ? void 0 : req.email, null, request, (_7 = req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _7 !== void 0 ? _7 : null);
                }
                returnResponse = eventTicketSaveResponse.data;
                return response.status(200).json(returnResponse);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.saveScheduleTaskWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let eventTaskRequest = request.body;
                eventTaskRequest = yield this.appendIntegrationDetails(eventTaskRequest, undefined, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/webhook/schedule/task", "POST", eventTaskRequest);
                return response.status(200).json(calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.eventTaskList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const req = request.auth;
                let eventTaskRequest = request.body;
                eventTaskRequest = yield this.appendIntegrationDetails(eventTaskRequest, req, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/list", "POST", eventTaskRequest, req);
                const rows = (_d = (_c = (_b = (_a = calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.rows) !== null && _d !== void 0 ? _d : [];
                if (Array.isArray(rows) && rows.length > 0) {
                    const createdByIds = [...new Set(rows
                            .map((row) => row === null || row === void 0 ? void 0 : row.createdById)
                            .filter((createdById) => Boolean(createdById)))];
                    if (createdByIds.length > 0) {
                        const users = yield User_1.default.findAll({
                            where: {
                                uuid: { [sequelize_1.Op.in]: createdByIds }
                            },
                            attributes: ["uuid", "first_name", "last_name", "email", "extension"],
                            raw: true
                        });
                        const usersByUuid = new Map(users.map((user) => {
                            var _a, _b;
                            return [
                                user.uuid,
                                {
                                    uuid: user.uuid,
                                    name: `${(_a = user === null || user === void 0 ? void 0 : user.first_name) !== null && _a !== void 0 ? _a : ""} ${(_b = user === null || user === void 0 ? void 0 : user.last_name) !== null && _b !== void 0 ? _b : ""}`.trim(),
                                    email: user.email,
                                    extension: user.extension
                                }
                            ];
                        }));
                        rows.forEach((row) => {
                            var _a;
                            row.createdByDetails = (_a = usersByUuid.get(row === null || row === void 0 ? void 0 : row.createdById)) !== null && _a !== void 0 ? _a : null;
                        });
                    }
                }
                return response.status(200).json(calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.eventTaskDetailById = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const req = request.auth;
                let requestedData = request.body;
                requestedData = yield this.appendIntegrationDetails(requestedData, req, request);
                const queryParams = request.params;
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi(`calendar/event-task/detail/${queryParams === null || queryParams === void 0 ? void 0 : queryParams.eventTaskId}`, "POST", requestedData, // Data if it's a POST request
                req);
                let meetingId = (_c = (_b = (_a = calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result[0]) === null || _c === void 0 ? void 0 : _c.referenceId;
                const meetingDetailResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/detail/${meetingId}`, "POST", requestedData, // Data if it's a POST request
                req);
                calendarApiResponse.data.data.result[0].meetingDetail = (_e = (_d = meetingDetailResponse === null || meetingDetailResponse === void 0 ? void 0 : meetingDetailResponse.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result[0];
                return response.status(200).json(calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.removeEventTask = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let eventTaskRequest = request.body;
                eventTaskRequest = yield this.appendIntegrationDetails(eventTaskRequest, req, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/remove", "DELETE", eventTaskRequest, req);
                return response.status(200).json(calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.updateEventTaskStatus = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
            try {
                const req = request.auth;
                let eventTaskRequest = request.body;
                eventTaskRequest = yield this.appendIntegrationDetails(eventTaskRequest, req, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/update-status", "POST", eventTaskRequest, req);
                const eventTaskResult = (_b = (_a = calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result;
                if (eventTaskResult) {
                    const reminderModes = Array.isArray(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.reminderMode) ? eventTaskResult.reminderMode : [];
                    const hasNotificationReminder = reminderModes.length === 0
                        ? true
                        : reminderModes.some((mode) => String(mode).toUpperCase() === 'NOTIFICATION');
                    const hasEmailReminder = reminderModes.some((mode) => String(mode).toUpperCase() === 'EMAIL');
                    if (hasNotificationReminder || hasEmailReminder) {
                        const assignedMembers = Array.isArray(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.assignTo) ? eventTaskResult.assignTo : [];
                        const memberEmails = Array.from(new Set(assignedMembers
                            .map((member) => member === null || member === void 0 ? void 0 : member.email)
                            .filter((email) => Boolean(email))));
                        const membersWithProfile = memberEmails.length
                            ? yield User_1.default.findAll({
                                attributes: ['email', 'extension', 'caller_id'],
                                where: {
                                    email: {
                                        [sequelize_1.Op.in]: memberEmails
                                    }
                                },
                                raw: true
                            })
                            : [];
                        const memberProfileMap = new Map(membersWithProfile.map((member) => [member === null || member === void 0 ? void 0 : member.email, member]));
                        const taskName = (_c = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.name) !== null && _c !== void 0 ? _c : 'Task';
                        const taskDate = (eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime)
                            ? (0, moment_1.default)(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime).format('YYYY-MM-DD HH:mm:ss')
                            : '';
                        const taskStatus = (eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.status) ? String(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.status).replace(/_/g, ' ') : 'UPDATED';
                        const notificationDescription = taskDate
                            ? `"${taskName}" status updated to "${taskStatus}". Task date: ${taskDate}`
                            : `"${taskName}" status updated to "${taskStatus}".`;
                        for (const member of assignedMembers) {
                            if (!(member === null || member === void 0 ? void 0 : member.email)) {
                                continue;
                            }
                            const memberProfile = memberProfileMap.get(member === null || member === void 0 ? void 0 : member.email);
                            const notificationPayloadData = {
                                type: 'calendar_task',
                                email_notification: hasEmailReminder
                                    ? {
                                        subject: 'Task Status Updated',
                                        body: 'TASK_REMINDER_NOTIFICATION',
                                        template: true,
                                        data: {
                                            name: taskName,
                                            description: notificationDescription,
                                            startUtc: (_d = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime) !== null && _d !== void 0 ? _d : null,
                                            status: (_e = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.status) !== null && _e !== void 0 ? _e : null,
                                            support_email: (_f = process.env.SUPPORT_EMAIL) !== null && _f !== void 0 ? _f : "support@example.com",
                                            year: new Date().getFullYear()
                                        }
                                    }
                                    : null,
                                socket_notification: hasNotificationReminder
                                    ? {
                                        data: {
                                            domain: req === null || req === void 0 ? void 0 : req.domain,
                                            extension: (_g = memberProfile === null || memberProfile === void 0 ? void 0 : memberProfile.extension) !== null && _g !== void 0 ? _g : req === null || req === void 0 ? void 0 : req.extension,
                                            type: 'calendar_task',
                                            from: 'INTERNAL',
                                            didNumber: (_h = memberProfile === null || memberProfile === void 0 ? void 0 : memberProfile.caller_id) !== null && _h !== void 0 ? _h : req === null || req === void 0 ? void 0 : req.caller_id,
                                            time: new Date(),
                                            description: notificationDescription,
                                            category: (_j = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.category) !== null && _j !== void 0 ? _j : null,
                                            startUtc: (_k = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime) !== null && _k !== void 0 ? _k : null,
                                            status: (_l = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.status) !== null && _l !== void 0 ? _l : null,
                                            eventTaskId: (_m = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult._id) !== null && _m !== void 0 ? _m : null
                                        }
                                    }
                                    : null,
                                sms_notification: null
                            };
                            yield SmsController_1.SmsController.sendNotification(notificationPayloadData, member === null || member === void 0 ? void 0 : member.email, null, request, (_o = req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _o !== void 0 ? _o : null);
                        }
                    }
                }
                return response.status(200).json(calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
        this.assignEventTaskMembers = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            try {
                const req = request.auth;
                let eventTaskRequest = request.body;
                eventTaskRequest = yield this.appendIntegrationDetails(eventTaskRequest, req, request);
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/assign-members", "POST", eventTaskRequest, req);
                const eventTaskResult = (_b = (_a = calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result;
                const reminderModes = Array.isArray(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.reminderMode) ? eventTaskResult.reminderMode : [];
                const hasNotificationReminder = reminderModes.some((mode) => String(mode).toUpperCase() === 'NOTIFICATION');
                const hasEmailReminder = reminderModes.some((mode) => String(mode).toUpperCase() === 'EMAIL');
                if (eventTaskResult && (eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.category) === 'TASK' && (hasNotificationReminder || hasEmailReminder)) {
                    const assignedMembers = Array.isArray(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.assignTo) ? eventTaskResult.assignTo : [];
                    const memberEmails = assignedMembers.map((member) => member === null || member === void 0 ? void 0 : member.email).filter((email) => Boolean(email));
                    const membersWithProfile = memberEmails.length
                        ? yield User_1.default.findAll({
                            attributes: ['email', 'extension', 'caller_id'],
                            where: {
                                email: {
                                    [sequelize_1.Op.in]: memberEmails
                                }
                            },
                            raw: true
                        })
                        : [];
                    const memberProfileMap = new Map(membersWithProfile.map((member) => [member === null || member === void 0 ? void 0 : member.email, member]));
                    const taskName = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.name;
                    const taskDate = (eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime) ? (0, moment_1.default)(eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime).format('YYYY-MM-DD HH:mm:ss') : '';
                    const notificationDescription = taskDate ? `"${taskName}" task assigned to you. Task date: ${taskDate}` : `"${taskName}" task assigned to you`;
                    for (const member of assignedMembers) {
                        if (!(member === null || member === void 0 ? void 0 : member.email)) {
                            continue;
                        }
                        const memberProfile = memberProfileMap.get(member === null || member === void 0 ? void 0 : member.email);
                        let notificationPayloadData = {
                            type: 'calendar_task',
                            email_notification: hasEmailReminder
                                ? {
                                    subject: 'Task Assigned',
                                    body: 'TASK_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        name: taskName,
                                        description: notificationDescription,
                                        startUtc: (_c = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime) !== null && _c !== void 0 ? _c : null,
                                        endUtc: (_d = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.endTime) !== null && _d !== void 0 ? _d : null,
                                        support_email: (_e = process.env.SUPPORT_EMAIL) !== null && _e !== void 0 ? _e : "support@example.com",
                                        year: new Date().getFullYear()
                                    }
                                }
                                : null,
                            socket_notification: hasNotificationReminder
                                ? {
                                    data: {
                                        domain: req === null || req === void 0 ? void 0 : req.domain,
                                        extension: (_f = memberProfile === null || memberProfile === void 0 ? void 0 : memberProfile.extension) !== null && _f !== void 0 ? _f : req === null || req === void 0 ? void 0 : req.extension,
                                        type: 'calendar_task',
                                        from: 'INTERNAL',
                                        didNumber: (_g = memberProfile === null || memberProfile === void 0 ? void 0 : memberProfile.caller_id) !== null && _g !== void 0 ? _g : req === null || req === void 0 ? void 0 : req.caller_id,
                                        time: new Date(),
                                        description: notificationDescription,
                                        category: (_h = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.category) !== null && _h !== void 0 ? _h : null,
                                        startUtc: (_j = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult.startTime) !== null && _j !== void 0 ? _j : null,
                                        eventTaskId: (_l = (_k = eventTaskResult === null || eventTaskResult === void 0 ? void 0 : eventTaskResult._id) !== null && _k !== void 0 ? _k : eventTaskRequest === null || eventTaskRequest === void 0 ? void 0 : eventTaskRequest.eventTaskId) !== null && _l !== void 0 ? _l : null
                                    }
                                }
                                : null,
                            sms_notification: null
                            // sms_notification: {
                            //     data: {
                            //         body: notificationDescription
                            //     }
                            // }
                        };
                        yield SmsController_1.SmsController.sendNotification(notificationPayloadData, member === null || member === void 0 ? void 0 : member.email, null, request, (_m = req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _m !== void 0 ? _m : null);
                    }
                }
                return response.status(200).json(calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data);
            }
            catch (error) {
                if (error instanceof CalendarApiService_1.CalendarApiError) {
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
exports.CalendarController = CalendarController;
