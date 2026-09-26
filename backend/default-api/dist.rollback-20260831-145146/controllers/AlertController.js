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
const BaseController_1 = __importDefault(require("../controllers/BaseController"));
const SmsController_1 = require("../controllers/SmsController");
const AlertService_1 = require("../services/alerts/AlertService");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const User_1 = __importDefault(require("../models/User"));
const normalizeOptionalString = (value) => {
    if (typeof value !== "string") {
        return undefined;
    }
    const normalized = value.trim();
    return normalized ? normalized : undefined;
};
class AlertController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.sendOperatorSecurityAlertNotification = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const requestData = request.body || {};
            const recipient = requestData.recipient || {};
            const alert = requestData.alert || {};
            const securityAlertSettings = ((_a = requestData === null || requestData === void 0 ? void 0 : requestData.notification_settings) === null || _a === void 0 ? void 0 : _a.security_alert) || {};
            const sendEmail = Boolean(securityAlertSettings.email);
            const sendSms = Boolean(securityAlertSettings.sms);
            let companyUuid = normalizeOptionalString(requestData.company_uuid);
            const userUuid = normalizeOptionalString(requestData.user_uuid);
            if (!companyUuid && userUuid) {
                const user = yield User_1.default.findOne({
                    attributes: ["company_uuid"],
                    where: {
                        uuid: userUuid,
                    },
                });
                companyUuid = normalizeOptionalString(user === null || user === void 0 ? void 0 : user.company_uuid);
            }
            if (!companyUuid) {
                const contextError = new Error("company_uuid or a user_uuid linked to a company is required for MCM security-alert notification.");
                contextError.statusCode = 422;
                throw contextError;
            }
            if (!sendEmail && !sendSms) {
                const channelError = new Error("At least one security-alert notification channel is required.");
                channelError.statusCode = 422;
                throw channelError;
            }
            if (sendEmail && !recipient.email) {
                const emailError = new Error("Recipient email is required when the email channel is enabled.");
                emailError.statusCode = 422;
                throw emailError;
            }
            if (sendSms && (!recipient.phone || !requestData.sms_body)) {
                const smsError = new Error("Recipient phone and sms_body are required when the SMS channel is enabled.");
                smsError.statusCode = 422;
                throw smsError;
            }
            const notificationData = {
                type: "security_alert",
                notification_settings: requestData.notification_settings,
                email_notification: sendEmail ? {
                    subject: alert.title,
                    body: "SECURITY_ALERT_NOTIFICATION",
                    template: true,
                    data: {
                        subject: alert.title,
                        body: alert.summary,
                        title: alert.title,
                        description: alert.summary,
                        name: recipient.name || "Security Team",
                        severity: alert.severity || "SEV-3",
                        action_url: requestData.action_url,
                    },
                } : null,
                sms_notification: sendSms ? {
                    service_type: requestData.sms_provider || "DIDWW",
                    data: {
                        to: recipient.phone,
                        body: requestData.sms_body,
                    },
                } : null,
            };
            const deliveryResult = yield SmsController_1.SmsController.sendNotification(notificationData, recipient.email || "", null, null, companyUuid);
            const expectedChannels = [
                ...(sendEmail ? ["email"] : []),
                ...(sendSms ? ["sms"] : []),
            ];
            const failedChannels = expectedChannels.filter((channel) => {
                const delivery = Array.isArray(deliveryResult)
                    ? deliveryResult.find((item) => (item === null || item === void 0 ? void 0 : item.channel) === channel)
                    : null;
                return !(delivery === null || delivery === void 0 ? void 0 : delivery.result);
            });
            if (failedChannels.length) {
                const deliveryError = new Error(`Security-alert delivery failed for channels: ${failedChannels.join(", ")}.`);
                deliveryError.statusCode = 502;
                throw deliveryError;
            }
            return this.sendSuccess(response, "Security-alert notification sent successfully", {
                recipient: {
                    name: recipient.name,
                    email: recipient.email || null,
                    phone: recipient.phone || null,
                },
                delivery: deliveryResult,
            });
        });
        this.ingest = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const requestData = request.body || {};
            const context = (requestData === null || requestData === void 0 ? void 0 : requestData.context) || {};
            const normalizedContext = {
                scopeType: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.scopeType),
                scopeValue: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.scopeValue) || "unknown-scope",
                scopeCountry: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.scopeCountry) || null,
                userUuid: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.userUuid) || null,
                companyUuid: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.companyUuid) || null,
                title: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.title),
                summary: normalizeOptionalString(context === null || context === void 0 ? void 0 : context.summary),
                payload: Object.assign(Object.assign({}, ((context === null || context === void 0 ? void 0 : context.payload) || {})), ((requestData === null || requestData === void 0 ? void 0 : requestData.service)
                    ? { source_service: String(requestData.service).trim() }
                    : {})),
            };
            const alertResult = (requestData === null || requestData === void 0 ? void 0 : requestData.mode) === "metric"
                ? yield AlertService_1.AlertService.evaluateMetric(requestData === null || requestData === void 0 ? void 0 : requestData.rule_key, (requestData === null || requestData === void 0 ? void 0 : requestData.measurements) || [], normalizedContext)
                : yield AlertService_1.AlertService.ingestSignal(requestData === null || requestData === void 0 ? void 0 : requestData.rule_key, normalizedContext);
            const shouldNotifyUser = typeof (requestData === null || requestData === void 0 ? void 0 : requestData.notify_user) === "boolean"
                ? requestData.notify_user
                : (_a = alertResult === null || alertResult === void 0 ? void 0 : alertResult.rule) === null || _a === void 0 ? void 0 : _a.notifyUser;
            if ((alertResult === null || alertResult === void 0 ? void 0 : alertResult.shouldNotify) &&
                shouldNotifyUser &&
                normalizedContext.userUuid) {
                CommonHelper_1.default.sendSecurityAlertNotification(alertResult.alert, normalizedContext.userUuid, {
                    actionPath: normalizeOptionalString((_b = requestData === null || requestData === void 0 ? void 0 : requestData.notification) === null || _b === void 0 ? void 0 : _b.actionPath) ||
                        ((_c = alertResult === null || alertResult === void 0 ? void 0 : alertResult.rule) === null || _c === void 0 ? void 0 : _c.actionPath),
                    description: normalizeOptionalString((_d = requestData === null || requestData === void 0 ? void 0 : requestData.notification) === null || _d === void 0 ? void 0 : _d.description),
                    isSendEmail: typeof ((_e = requestData === null || requestData === void 0 ? void 0 : requestData.notification) === null || _e === void 0 ? void 0 : _e.isSendEmail) === "boolean"
                        ? requestData.notification.isSendEmail
                        : true,
                }).catch((notificationError) => {
                    console.error("AlertController ~ ingest ~ security alert notification failed:", notificationError);
                });
            }
            const result = {
                alert: alertResult === null || alertResult === void 0 ? void 0 : alertResult.alert,
                shouldNotify: alertResult === null || alertResult === void 0 ? void 0 : alertResult.shouldNotify,
                rule: (alertResult === null || alertResult === void 0 ? void 0 : alertResult.rule)
                    ? {
                        key: alertResult.rule.key,
                        group: alertResult.rule.group,
                        actionPath: alertResult.rule.actionPath,
                        notifyUser: alertResult.rule.notifyUser || false,
                    }
                    : null,
            };
            return this.sendSuccess(response, "Alert ingested successfully", result);
        });
    }
}
exports.default = AlertController;
