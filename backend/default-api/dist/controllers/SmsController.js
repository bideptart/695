"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SmsController = void 0;
const BaseController_1 = require("../base/BaseController");
const companySection_1 = require("../lib/companySection");
const smsMessagingRules_1 = require("../lib/smsMessagingRules");
const blockedNumbers_1 = require("../lib/blockedNumbers");
const ResponseModel_1 = require("../base/ResponseModel");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const Organisation_1 = __importDefault(require("../models/Admin/Organisation"));
const SmsRate_1 = __importDefault(require("../models/Admin/SmsRate"));
const Company_1 = __importDefault(require("../models/Company"));
const Plan_1 = __importDefault(require("../models/Plan"));
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const OmniChannel_1 = __importDefault(require("../models/OmniChannel"));
const OmniChannelSetting_1 = __importDefault(require("../models/OmniChannelSetting"));
const User_1 = __importDefault(require("../models/User"));
const WebhookModel_1 = __importDefault(require("../models/WebhookModel"));
const ContactApiService_1 = require("../services/ContactApiService");
const NotificationApiService_1 = require("../services/NotificationApiService");
const notificationSettings_1 = require("../helpers/notificationSettings");
const personNotify = __importStar(require("../helpers/personNotify"));
const SmsApiService_1 = require("../services/SmsApiService");
const AlertService_1 = require("../services/alerts/AlertService");
const OtpCountryService_1 = require("../services/OtpCountryService");
const SignupIdentityValidationService_1 = require("../services/SignupIdentityValidationService");
const CompanyUsageBillingHelper_1 = __importDefault(require("../helpers/CompanyUsageBillingHelper"));
const SmsAllowanceHelper = __importStar(require("../helpers/SmsAllowanceHelper")); // plan-sms-allowance
const TenantApiService_1 = require("../services/TenantApiService");
const paginate_1 = require("../utils/paginate");
const google_libphonenumber_1 = require("google-libphonenumber");
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const AuthController_1 = __importDefault(require("./AuthController"));
const DidController_1 = __importDefault(require("./DID/DidController"));
const SMS_SECURITY_SERVICE = "mycountrymobile-api";
const createSmsOtpError = (message, statusCode = 422) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};
const buildSmsOtpBlockedMessage = (retryAfterSeconds) => retryAfterSeconds && retryAfterSeconds > 0
    ? `Too many attempts. Please try again after ${retryAfterSeconds} seconds`
    : "Too many attempts. Please try again later";
const buildSmsOtpSecurityError = (result) => {
    var _b;
    const retryAfterSeconds = Number((result === null || result === void 0 ? void 0 : result.retryAfterSeconds) || ((_b = result === null || result === void 0 ? void 0 : result.activeBlock) === null || _b === void 0 ? void 0 : _b.retry_after_seconds) || 0) || null;
    return createSmsOtpError((result === null || result === void 0 ? void 0 : result.message) || buildSmsOtpBlockedMessage(retryAfterSeconds), Number((result === null || result === void 0 ? void 0 : result.statusCode) || (result === null || result === void 0 ? void 0 : result.status) || 429) || 429);
};
const buildSmsOtpAlertContext = (clientIp, phone, payload, user, scopeCountry) => ({
    scopeType: "ip",
    scopeValue: clientIp || phone || "unknown",
    scopeCountry: scopeCountry || null,
    userUuid: (user === null || user === void 0 ? void 0 : user.uuid) || null,
    companyUuid: (user === null || user === void 0 ? void 0 : user.company_uuid) || null,
    payload: Object.assign({ ip_address: clientIp, phone }, (payload || {})),
});
const checkSmsOtpActionBlock = (ruleKey, context) => __awaiter(void 0, void 0, void 0, function* () {
    const result = yield AlertService_1.AlertService.checkActionBlock(ruleKey, context);
    if (result === null || result === void 0 ? void 0 : result.isBlocked) {
        throw buildSmsOtpSecurityError(result);
    }
});
const evaluateSmsOtpAction = (ruleKey, context) => __awaiter(void 0, void 0, void 0, function* () {
    const result = yield AlertService_1.AlertService.evaluateAction(ruleKey, context, SMS_SECURITY_SERVICE);
    if (result === null || result === void 0 ? void 0 : result.actionTriggered) {
        throw buildSmsOtpSecurityError(result);
    }
});
const normalizeSmsOtpPhone = (phone) => {
    const normalizedPhone = CommonHelper_1.default.sanitizePhoneNumber(String(phone || ""));
    if (!normalizedPhone) {
        throw createSmsOtpError("Invalid phone number");
    }
    return normalizedPhone;
};
const getCountryFromPhone = (phone) => {
    try {
        const phoneUtil = google_libphonenumber_1.PhoneNumberUtil.getInstance();
        const parsedNumber = phoneUtil.parseAndKeepRawInput(phone);
        return phoneUtil.getRegionCodeForNumber(parsedNumber) || null;
    }
    catch (_error) {
        return null;
    }
};
class SmsController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.sendSms = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e, _f, _g, _h, _j, _k;
            try {
                const req = request.auth;
                let sms = request.body;
                const isMMS = (sms === null || sms === void 0 ? void 0 : sms.isMMS) === true;
                let formattedPhone = CommonHelper_1.default.sanitizePhoneNumber(sms === null || sms === void 0 ? void 0 : sms.to, false);
                const getToNumberData = yield DidController_1.default.getToNumberData(formattedPhone);
                let regionCode = null;
                try {
                    const phoneUtil = google_libphonenumber_1.PhoneNumberUtil.getInstance();
                    const number = phoneUtil.parseAndKeepRawInput(formattedPhone);
                    regionCode = phoneUtil.getRegionCodeForNumber(number) || null;
                }
                catch (_) {
                    regionCode = null;
                }
                const getCompany = yield Company_1.default.findOne({
                    where: { uuid: req === null || req === void 0 ? void 0 : req.company_uuid },
                    attributes: [
                        "uuid",
                        "credits",
                        "amount",
                        "allow_sms_countries",
                        "free_sms",
                        "free_mms",
                        "db_name",
                        "plan_uuid",
                    ],
                });
                if (!getCompany) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `Company not found`
                        },
                    }));
                }
                /* Company > Messaging > "Allow SMS and MMS". Off means nobody here
                   texts anyone outside the company, whatever screen they use. Unset,
                   or unreadable, means yes - texting worked before the switch existed. */
                const messagingRule = yield (0, companySection_1.readCompanySection)(String(getCompany.db_name || ""), getCompany.uuid, "company_messaging", req === null || req === void 0 ? void 0 : req.uuid);
                if (!(0, companySection_1.smsAllowedFrom)(messagingRule)) {
                    return response.status(403).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Texting is switched off for your company. An administrator can turn it on under Company > Messaging.",
                        },
                    }));
                }
                /* Somebody who texted STOP to this company gets nothing more, from
                   any of its numbers, until they text START. The one exception is
                   the STOP confirmation itself, which the inbound webhook sends
                   through here with a flag no outside request can carry. */
                if (!request.optoutConfirmation && (yield (0, smsMessagingRules_1.isOptedOut)(getCompany.uuid, sms === null || sms === void 0 ? void 0 : sms.to))) {
                    return response.status(403).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "This person has texted STOP to your company, so no more texts can be sent to them. They can text START to opt back in.",
                        },
                    }));
                }
                /* Company > Messaging > "Allow texting from unregistered US numbers".
                   Off (the default) means a text from a US number leaves only when
                   the company's 10DLC brand is verified. Verified is checked live
                   against the registry record the SMS service holds; a lookup that
                   fails is logged and lets the text through, because refusing every
                   US text over a lookup outage is the worse failure. Campaign-level
                   registration is not checked here: no campaign is registered on
                   the estate yet, so that test would stop all US texting today. */
                if (!(0, smsMessagingRules_1.unregisteredUsAllowedFrom)(messagingRule) && (0, smsMessagingRules_1.regionOf)(sms === null || sms === void 0 ? void 0 : sms.from) === "US") {
                    let verified = null;
                    try {
                        const brandResponse = yield SmsApiService_1.SmsApiService.callSmsApi("ten-dlc/brand-verified", "POST", {}, req);
                        const result = (_c = (_b = brandResponse === null || brandResponse === void 0 ? void 0 : brandResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result;
                        verified = typeof (result === null || result === void 0 ? void 0 : result.verified) === "boolean" ? result.verified : null;
                    }
                    catch (error) {
                        console.error("[SMS_10DLC] brand lookup failed, allowing the send:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    }
                    if (verified === false) {
                        return response.status(403).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "This number is not registered for US business texting (10DLC), so the text was not sent. An administrator can register your brand under 10DLC Compliance, or allow texting from unregistered US numbers under Company > Messaging.",
                            },
                        }));
                    }
                }
                const planRateCards = yield Plan_1.default.findOne({
                    where: { uuid: getCompany.plan_uuid },
                    attributes: ["sms_rate_card_uuid", "mms_rate_card_uuid"],
                });
                const selectedRatecardUuid = isMMS ? planRateCards === null || planRateCards === void 0 ? void 0 : planRateCards.mms_rate_card_uuid : planRateCards === null || planRateCards === void 0 ? void 0 : planRateCards.sms_rate_card_uuid;
                if (!selectedRatecardUuid) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${isMMS ? "MMS" : "SMS"} rate card is not configured for the company plan.`
                        },
                    }));
                }
                let queryOptions = {};
                const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(sms === null || sms === void 0 ? void 0 : sms.to);
                if (prefixValueArr.length > 0) {
                    queryOptions.where = {
                        dialprefix: { [sequelize_1.Op.in]: prefixValueArr }
                    };
                }
                if (regionCode) {
                    queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { alpha2code: regionCode });
                }
                const smsRates = yield SmsRate_1.default.findOne({
                    where: Object.assign(Object.assign({}, queryOptions.where), { ratecard_uuid: selectedRatecardUuid, service: isMMS ? "MMS" : "SMS", status: "A" }),
                    attributes: [
                        "dialprefix",
                        "destination",
                        "rate",
                        "type",
                        "alpha2code",
                        "billingblock",
                        "progressiveblock",
                        "description",
                    ],
                    order: [
                        [(0, sequelize_1.fn)("CHAR_LENGTH", (0, sequelize_1.col)("dialprefix")), "DESC"],
                        ["rate", "DESC"],
                    ],
                });
                const smsRate = Number(smsRates === null || smsRates === void 0 ? void 0 : smsRates.rate);
                if (!Number.isFinite(smsRate) || smsRate <= 0) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `No active ${isMMS ? "MMS" : "SMS"} rate was found for the destination.`,
                        },
                    }));
                }
                const resolvedRegionCode = regionCode || (smsRates === null || smsRates === void 0 ? void 0 : smsRates.alpha2code) || null;
                const allowedSmsCountries = Array.isArray(getCompany.allow_sms_countries) ? getCompany.allow_sms_countries : [];
                const isSmsCountryAllowed = allowedSmsCountries.some((country) => { var _b; return String((_b = country === null || country === void 0 ? void 0 : country.country_code_iso2) !== null && _b !== void 0 ? _b : "").trim().toUpperCase() === String(resolvedRegionCode !== null && resolvedRegionCode !== void 0 ? resolvedRegionCode : "").trim().toUpperCase(); });
                const segmentDetails = CommonHelper_1.default.calculateSegments(sms === null || sms === void 0 ? void 0 : sms.text);
                const messageSegments = isMMS ? 1 : Number(segmentDetails.segments || 1);
                const messageCost = CompanyUsageBillingHelper_1.default.normalizeCharge(smsRate * messageSegments);
                const hasEnoughCredits = isSmsCountryAllowed && Number(getCompany.credits || 0) >= messageCost;
                const hasEnoughWallet = Number(getCompany.amount || 0) >= messageCost;
                // plan-sms-allowance: free texts on the plan let the message go even with an empty wallet
                const hasAllowance = SmsAllowanceHelper.hasAllowance(getCompany, isMMS, isSmsCountryAllowed);
                if (!hasAllowance && !hasEnoughCredits && !hasEnoughWallet) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: isSmsCountryAllowed ? "Insufficient credits and wallet balance." : "Insufficient wallet balance.",
                        },
                    }));
                }
                sms = Object.assign(Object.assign({}, sms), { to_tenant_uuid: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.tenant_uuid, to_user_uuid: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.user_uuid, sms_rate: smsRate, destination_country: resolvedRegionCode });
                let contactResult;
                try {
                    const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/search", "POST", { phone: formattedPhone, company_uuid: getCompany === null || getCompany === void 0 ? void 0 : getCompany.uuid, db_name: getCompany === null || getCompany === void 0 ? void 0 : getCompany.db_name, type: "CONTACT" });
                    contactResult = ((_d = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _d === void 0 ? void 0 : _d.data) || ((_f = (_e = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.data) || ((_j = (_h = (_g = contactApiResponse.data) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.data) === null || _j === void 0 ? void 0 : _j.result);
                }
                catch (error) {
                    console.error("Error fetching contact data:", error);
                }
                sms.to_contact_name = `${(contactResult === null || contactResult === void 0 ? void 0 : contactResult.firstName) || ''} ${(contactResult === null || contactResult === void 0 ? void 0 : contactResult.lastName) || ''}`;
                sms.to_contact_id = (_k = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contactUuid) !== null && _k !== void 0 ? _k : null;
                if (sms === null || sms === void 0 ? void 0 : sms.api_key) {
                    delete sms.api_key;
                } // Deleting in case if the hit came from zapier webhook
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/send-didww", "POST", sms, req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    const requestedStatus = Number((error === null || error === void 0 ? void 0 : error.statusCode) || 500);
                    const statusCode = Number.isInteger(requestedStatus)
                        && requestedStatus >= 400
                        && requestedStatus <= 599
                        ? requestedStatus
                        : 500;
                    return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        this.sendOtp = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e, _f, _g;
            try {
                const clientIp = yield CommonHelper_1.default.getClientIp(request);
                const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(request, clientIp);
                const phone = normalizeSmsOtpPhone((_b = request.body) === null || _b === void 0 ? void 0 : _b.phone);
                const user = yield User_1.default.findOne({
                    where: {
                        phone,
                    },
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "role",
                        "extension",
                        "caller_id",
                        "phone",
                    ],
                    raw: true,
                });
                if (!user) {
                    throw createSmsOtpError("Phone number not registered");
                }
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.company_uuid,
                    },
                    attributes: ["uuid", "country", "db_name"],
                    raw: true,
                });
                const phoneCountry = getCountryFromPhone(phone);
                const securityContext = buildSmsOtpAlertContext(clientIp, phone, {
                    device_id: (_d = (_c = request.body) === null || _c === void 0 ? void 0 : _c.device_id) !== null && _d !== void 0 ? _d : null,
                    country: (_f = phoneCountry !== null && phoneCountry !== void 0 ? phoneCountry : (_e = request.body) === null || _e === void 0 ? void 0 : _e.country) !== null && _f !== void 0 ? _f : company === null || company === void 0 ? void 0 : company.country,
                    channel: "sms_send_otp",
                }, user, scopeCountry);
                yield checkSmsOtpActionBlock("otp_request_ip_velocity", securityContext);
                yield checkSmsOtpActionBlock("user_login_failure_velocity", securityContext);
                yield evaluateSmsOtpAction("otp_request_ip_velocity", securityContext);
                yield OtpCountryService_1.OtpCountryService.assertCountryAllowed(phoneCountry, (_g = request.body) === null || _g === void 0 ? void 0 : _g.country, company === null || company === void 0 ? void 0 : company.country);
                yield SignupIdentityValidationService_1.SignupIdentityValidationService.assertOtpDestinationAllowed(phone);
                const otp = Math.floor(100000 + Math.random() * 900000).toString();
                const smsPayload = {
                    to: phone,
                    text: `Your MyCountryMobile OTP is ${otp}. It is valid for 10 minutes.`,
                    direction: "OUTBOUND",
                };
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/send-otp", "POST", smsPayload, Object.assign(Object.assign({}, user), { db_name: company === null || company === void 0 ? void 0 : company.db_name }));
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof SmsApiService_1.SmsApiError
                    ? error.statusCode
                    : Number((error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || 500);
                const message = statusCode === 500
                    ? `Internal server error: ${error === null || error === void 0 ? void 0 : error.message}`
                    : error === null || error === void 0 ? void 0 : error.message;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: Object.assign({ message }, (error instanceof SmsApiService_1.SmsApiError ? { service: error === null || error === void 0 ? void 0 : error.service } : {})),
                }));
            }
        });
        this.sendSmsOmni = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let sms = request.body;
                let getToNumberData;
                getToNumberData = yield DidController_1.default.getOmniToNumberData(sms === null || sms === void 0 ? void 0 : sms.from);
                sms = Object.assign(Object.assign({}, sms), { to_tenant_uuid: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.tenant_uuid, to_user_uuid: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.user_uuid, token: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.token, number_app_id: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.number_app_id, tenant_uuid: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.tenant_uuid, user_uuid: getToNumberData === null || getToNumberData === void 0 ? void 0 : getToNumberData.user_uuid });
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/send-omni", "POST", sms, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.didSmsList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const listSms = request.body;
                if (listSms === null || listSms === void 0 ? void 0 : listSms.search) {
                    listSms.search = CommonHelper_1.default.removeSpaces(listSms.search);
                }
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/did-list", "POST", listSms, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.didOmniSmsList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const listSms = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/omni/did-list", "POST", listSms, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.smsList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const listSms = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/list", "POST", listSms, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.smsOmniList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b;
            try {
                const req = request.auth;
                const listSms = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/omni/list", "POST", listSms, // Data if it's a POST request
                req);
                const responseData = smsApiResponse.data;
                const omniMessages = (_b = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _b === void 0 ? void 0 : _b.result;
                if (Array.isArray(omniMessages)) {
                    const normalizeOmniNumber = (omniNumber) => omniNumber === undefined || omniNumber === null
                        ? ""
                        : String(omniNumber).trim().replace(/[\s-]+/g, "");
                    const getOmniNumbers = (message) => {
                        var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
                        const omniNumbers = [
                            message === null || message === void 0 ? void 0 : message.omni_number,
                            message === null || message === void 0 ? void 0 : message.omniNumber,
                            message === null || message === void 0 ? void 0 : message.omniChatId,
                            (_d = (_c = (_b = message === null || message === void 0 ? void 0 : message.response) === null || _b === void 0 ? void 0 : _b.customData) === null || _c === void 0 ? void 0 : _c.getOmniChannelDetails) === null || _d === void 0 ? void 0 : _d.omni_number,
                            (_l = (_k = (_j = (_h = (_g = (_f = (_e = message === null || message === void 0 ? void 0 : message.response) === null || _e === void 0 ? void 0 : _e.entry) === null || _f === void 0 ? void 0 : _f[0]) === null || _g === void 0 ? void 0 : _g.changes) === null || _h === void 0 ? void 0 : _h[0]) === null || _j === void 0 ? void 0 : _j.value) === null || _k === void 0 ? void 0 : _k.metadata) === null || _l === void 0 ? void 0 : _l.display_phone_number,
                            (_m = message === null || message === void 0 ? void 0 : message.response) === null || _m === void 0 ? void 0 : _m.businessId,
                            (_q = (_p = (_o = message === null || message === void 0 ? void 0 : message.response) === null || _o === void 0 ? void 0 : _o.entry) === null || _p === void 0 ? void 0 : _p[0]) === null || _q === void 0 ? void 0 : _q.id,
                        ].map(normalizeOmniNumber).filter((omniNumber) => omniNumber.length > 0);
                        return [...new Set(omniNumbers)];
                    };
                    const omniNumbers = [...new Set(omniMessages.flatMap(getOmniNumbers))];
                    const omniChannels = omniNumbers.length
                        ? yield OmniChannel_1.default.findAll({
                            where: {
                                company_uuid: req.company_uuid,
                                omni_number: { [sequelize_1.Op.in]: omniNumbers },
                            },
                            attributes: ["omni_number", "error_code", "error_message"],
                            raw: true,
                        })
                        : [];
                    const channelErrors = new Map(omniChannels.map((channel) => [
                        normalizeOmniNumber(channel.omni_number),
                        {
                            error_code: channel.error_code,
                            error_message: channel.error_message,
                        },
                    ]));
                    responseData.data.result = omniMessages.map((message) => {
                        var _b, _c;
                        const channelError = getOmniNumbers(message).map((omniNumber) => channelErrors.get(omniNumber)).find(Boolean);
                        return Object.assign(Object.assign({}, message), { error_code: (_b = channelError === null || channelError === void 0 ? void 0 : channelError.error_code) !== null && _b !== void 0 ? _b : null, error_message: (_c = channelError === null || channelError === void 0 ? void 0 : channelError.error_message) !== null && _c !== void 0 ? _c : null });
                    });
                }
                return response.status(200).json(responseData);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.deleteSMSHistory = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestData = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/delete-history", "DELETE", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getInboundSms = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b;
            try {
                const decodedData = request.body;
                decodedData.SMS_ID = yield CommonHelper_1.default.generateUniqueTimeString();
                const getInboundSmsData = yield AuthController_1.default.getInboundSmsData(decodedData);
                decodedData.customData = getInboundSmsData;
                const source = decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR;
                const getFromNumberData = yield DidController_1.default.getToNumberData(source);
                decodedData.customData.from_tenant_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.tenant_uuid;
                decodedData.customData.from_user_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.user_uuid;
                decodedData.customData.from_user_profile = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.user_profile;
                /* STOP / START are recorded before anything else, whatever the
                   company's texting switch says: an opt-out is the customer's
                   decision, not the company's. */
                const owner = (_b = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _b === void 0 ? void 0 : _b.getUser;
                const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
                const keyword = (0, smsMessagingRules_1.classifyKeyword)(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT);
                if (companyUuid && (keyword === "stop" || keyword === "start")) {
                    yield (0, smsMessagingRules_1.recordKeyword)(companyUuid, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR, keyword, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT);
                }
                /* Company > Messaging > "Allow SMS and MMS" off: the text is not
                   delivered to anybody's inbox and nothing is sent back. The raw
                   payload is already kept in the webhooks table by
                   getInboundSmsData, and this log line says what happened to it.
                   Unset or unreadable means deliver, as it always did. */
                const dbName = companyUuid ? yield (0, companySection_1.dbNameForCompany)(companyUuid) : "";
                const messaging = dbName ? yield (0, companySection_1.readCompanySection)(dbName, companyUuid, "company_messaging", String((owner === null || owner === void 0 ? void 0 : owner.uuid) || "")) : null;
                if (!(0, companySection_1.smsAllowedFrom)(messaging)) {
                    console.warn(`[SMS_OFF] inbound dropped: texting is off for company=${companyUuid} from=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR)} to=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR)} keyword=${keyword || "none"}`);
                    return response.status(200).json({ decodedData: decodedData, dropped: true, reason: "texting_off" });
                }
                /* The SMS service opens the company's own database to store the
                   text (X-db-name header, built from user.db_name). The owner
                   record from getInboundSmsData carries the domain but not the
                   database name, so every inbound was answered 422 "Tenant ID
                   missing in user" before this line. */
                if (owner && !owner.db_name && dbName)
                    owner.db_name = dbName;
                /* Directory > Blocked: a text from a blocked sender is not
                   delivered. The carrier is answered 200 (a refusal would only
                   make it retry), the raw payload stays in the webhooks table,
                   and the block's counter goes up so the screen can say so.
                   STOP/START above are still honoured first. */
                const block = dbName ? yield (0, blockedNumbers_1.blockFor)(dbName, companyUuid, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR, String((owner === null || owner === void 0 ? void 0 : owner.uuid) || ""), decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) : null;
                if (block) {
                    console.warn(`[SMS_BLOCKED] inbound dropped: sender is blocked company=${companyUuid} from=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR)} to=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR)} block=${block === null || block === void 0 ? void 0 : block._id} kind=${block === null || block === void 0 ? void 0 : block.kind} line=${block === null || block === void 0 ? void 0 : block.line}`);
                    return response.status(200).json({ decodedData: decodedData, dropped: true, reason: "blocked" });
                }
                /* MCM_PERSON_NOTIFY_V1: the number owner's own "SMS Notifications"
                   choices are delivered by notifyInboundSms below, after the
                   carrier has been answered and never in its way. sms-api's own
                   attempt reads getUser.settings.notification_settings - the
                   pre-3-Sep wrapped shape - so for a flat column it posted
                   notification-api an undefined block (400) and for a wrapped one
                   an e-mail with no content. It is handed an all-off block here so
                   the person is told exactly once. */
                const smsOwnerForNotify = owner ? Object.assign({}, (owner.dataValues || owner)) : null;
                if (owner) {
                    owner.settings = { notification_settings: { sms: { email: false, socket: false, sms: false, push: false } } };
                }
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
                if (smsOwnerForNotify) {
                    _a.notifyInboundSms(smsOwnerForNotify, decodedData, dbName).catch((error) => {
                        console.error("[SMS_NOTIFY] failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    });
                }
                /* STOP / START / HELP: answer with the standard line, or with the
                   HELP reply the company wrote down under Company > Messaging.
                   After the carrier has been answered, and never in its way - a
                   failure here is logged and that is all. */
                if (keyword) {
                    this.keywordAutoReply(decodedData, keyword, messaging).catch((error) => {
                        console.error("[SMS_KEYWORD] auto-reply failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    });
                }
                return response.status(200).json({ decodedData: decodedData });
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        /* A keyword auto-reply is an ordinary outbound text from the number that
           was texted, sent as its owner: same rate card, same credit check, same
           country rule and same 10DLC rule as a text typed in the Inbox, so it is
           billed and logged like any message. One reply per sender per keyword
           per hour. HELP uses the company's saved text and stays silent when
           there is none; STOP and START use the standard confirmation lines. */
        this.keywordAutoReply = (decodedData, keyword, messaging) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c;
            const owner = (_b = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _b === void 0 ? void 0 : _b.getUser;
            const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
            if (!(owner === null || owner === void 0 ? void 0 : owner.uuid) || !companyUuid)
                return;
            const from = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) || "").trim();
            const to = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR) || "").trim();
            if (!from || !to)
                return;
            const text = keyword === "stop" ? smsMessagingRules_1.STOP_REPLY : keyword === "start" ? smsMessagingRules_1.START_REPLY : (0, companySection_1.helpReplyFrom)(messaging);
            if (!text) {
                console.warn(`[SMS_KEYWORD] help from ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(to)} to ${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from)}: no HELP reply saved under Company > Messaging, nothing sent`);
                return;
            }
            if (!(yield (0, smsMessagingRules_1.replyAllowedOnce)(companyUuid, from, to, keyword))) {
                console.warn(`[SMS_KEYWORD] ${keyword} from ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(to)} to ${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from)}: already answered within the hour, nothing sent`);
                return;
            }
            const dbName = yield (0, companySection_1.dbNameForCompany)(companyUuid);
            if (!dbName)
                return;
            const fakeRequest = {
                auth: Object.assign(Object.assign({}, ((owner === null || owner === void 0 ? void 0 : owner.dataValues) || owner)), { company_uuid: companyUuid, db_name: dbName }),
                body: { from, to, text, direction: "Outbound" },
                headers: {},
                optoutConfirmation: keyword === "stop",
            };
            let status = 200;
            let body = null;
            const fakeResponse = {
                status(code) { status = code; return this; },
                send(payload) { body = payload; return this; },
                json(payload) { body = payload; return this; },
            };
            yield this.sendSms(fakeRequest, fakeResponse);
            const failed = status >= 400 || (body === null || body === void 0 ? void 0 : body.success) === false;
            console.warn(`[SMS_KEYWORD] ${keyword} ${failed ? "reply refused" : "replied"} from=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from)} to=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(to)} status=${status}${failed ? " reason=" + JSON.stringify(((_c = body === null || body === void 0 ? void 0 : body.error) === null || _c === void 0 ? void 0 : _c.message) || (body === null || body === void 0 ? void 0 : body.message) || "") : ""}`);
        });
        this.sendVoicemail = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e, _f;
            try {
                const requestedData = request.body;
                const { default: UserController } = yield Promise.resolve().then(() => __importStar(require("./UserController")));
                const getSendVoicemailData = yield UserController.getSendVoicemailData(requestedData);
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi("NO_DB", "webhook/send-voicemail", "POST", { users: getSendVoicemailData, data: requestedData });
                const tenantVoicemailResults = (_c = (_b = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result;
                if (tenantVoicemailResults == null || (Array.isArray(tenantVoicemailResults) && tenantVoicemailResults.length === 0)) {
                    return response.status(200).json(tenantApiResponse.data);
                }
                for (const [index, user] of getSendVoicemailData.entries()) {
                    const extension = String((user === null || user === void 0 ? void 0 : user.extension) || "").trim();
                    const callHistoryCount = tenantVoicemailResults[index];
                    const socketData = {
                        domain: (user === null || user === void 0 ? void 0 : user.domain) || "",
                        type: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) || "",
                        value: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.value) || "",
                        from: ((_d = requestedData === null || requestedData === void 0 ? void 0 : requestedData.from) === null || _d === void 0 ? void 0 : _d.trim()) || "",
                        name: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) || "",
                        didNumber: ((_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.didNumber) === null || _e === void 0 ? void 0 : _e.trim()) || "",
                        didName: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.didName) || "",
                        time: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.time) || "",
                        duration: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.duration) || "",
                        vmFile: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.vmfile) || "",
                        accountCode: (user === null || user === void 0 ? void 0 : user.uuid) || "",
                        tenant_uuid: (user === null || user === void 0 ? void 0 : user.company_uuid) || "",
                        extension,
                        call_id: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.callID) || "",
                        count: callHistoryCount,
                        persist: true,
                    };
                    let notificationPayloadData = {
                        type: "voicemail",
                        email_notification: null,
                        // email_notification: {
                        //     subject: `New Voicemail`,
                        //     body: "SEND_VOICEMAIL_NOTIFICATION",
                        //     template: true,
                        //     data: {
                        //         name: user?.name,
                        //         number: requestedData?.from?.trim(),
                        //         current_date: moment().format("YYYY-MM-DD"),
                        //         voicemail_url: `${process.env.MAIN_API_URL}/api/media/${user?.company_uuid}/recording/${requestedData?.vmfile}`,
                        //     },
                        // },
                        socket_notification: {
                            service_type: "SOCKET",
                            data: socketData,
                        },
                        sms_notification: null,
                    };
                    _a.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, request, (_f = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _f !== void 0 ? _f : null).catch((err) => {
                        console.error("SmsController ~ sendVoicemail ~ err:", err);
                    });
                }
                return response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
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
        this.smsLogs = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let sms = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/logs", "POST", sms, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.smsGraph = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let sms = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/graph", "POST", sms, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.missedCallNotification = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            try {
                const responseData = [];
                const requestedData = request.body;
                const { default: UserController } = yield Promise.resolve().then(() => __importStar(require("./UserController")));
                const getMissedCallNotificationData = yield UserController.getMissedCallNotificationData(requestedData);
                if (getMissedCallNotificationData && (getMissedCallNotificationData === null || getMissedCallNotificationData === void 0 ? void 0 : getMissedCallNotificationData.length) > 0) {
                    for (const user of getMissedCallNotificationData) {
                        const domain = ((_b = user === null || user === void 0 ? void 0 : user.dataValues) === null || _b === void 0 ? void 0 : _b.domain) ? (_c = user === null || user === void 0 ? void 0 : user.dataValues) === null || _c === void 0 ? void 0 : _c.domain : user === null || user === void 0 ? void 0 : user.domain;
                        const socketData = {
                            domain: (domain) ? domain : '',
                            type: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.type : '', // missedcall
                            value: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.value) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.value : '',
                            from: ((_d = requestedData === null || requestedData === void 0 ? void 0 : requestedData.from) === null || _d === void 0 ? void 0 : _d.trim()) ? (_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.from) === null || _e === void 0 ? void 0 : _e.trim() : '',
                            name: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.name : '',
                            didNumber: ((_f = requestedData === null || requestedData === void 0 ? void 0 : requestedData.didNumber) === null || _f === void 0 ? void 0 : _f.trim()) ? (_g = requestedData === null || requestedData === void 0 ? void 0 : requestedData.didNumber) === null || _g === void 0 ? void 0 : _g.trim() : '',
                            didName: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.didName) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.didName : '',
                            time: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.time) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.time : '',
                            duration: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.duration) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.duration : '',
                            vmFile: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.vmfile) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.vmfile : '',
                            accountCode: (user === null || user === void 0 ? void 0 : user.uuid) ? user === null || user === void 0 ? void 0 : user.uuid : '',
                            tenant_uuid: (user === null || user === void 0 ? void 0 : user.company_uuid) ? user === null || user === void 0 ? void 0 : user.company_uuid : '',
                            extension: (user === null || user === void 0 ? void 0 : user.extension) ? user === null || user === void 0 ? void 0 : user.extension : '',
                            call_id: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.callID) ? requestedData === null || requestedData === void 0 ? void 0 : requestedData.callID : '',
                            persist: true,
                        };
                        const notificationPayload = {
                            type: "missed",
                            email_notification: {
                                subject: "Missed Call",
                                body: "MISSED_CALL_NOTIFICATION",
                                template: true,
                                data: {
                                    subject: `Missed Call from ${(_h = requestedData === null || requestedData === void 0 ? void 0 : requestedData.from) === null || _h === void 0 ? void 0 : _h.trim()}`,
                                    name: user === null || user === void 0 ? void 0 : user.name,
                                    number: (_j = requestedData === null || requestedData === void 0 ? void 0 : requestedData.from) === null || _j === void 0 ? void 0 : _j.trim(),
                                    current_date: (0, moment_1.default)().format("YYYY-MM-DD"),
                                },
                            },
                            socket_notification: {
                                service_type: "SOCKET",
                                data: socketData,
                            },
                            sms_notification: {
                                service_type: "DIDWW",
                                data: {
                                    to: user === null || user === void 0 ? void 0 : user.phone,
                                    body: `You have received a missed call from ${(_k = requestedData === null || requestedData === void 0 ? void 0 : requestedData.from) === null || _k === void 0 ? void 0 : _k.trim()}`,
                                },
                            },
                            device_notification: {
                                service_type: "FIREBASE",
                                data: user,
                            },
                        };
                        _a.sendNotification(notificationPayload, user === null || user === void 0 ? void 0 : user.email, null, request, (_l = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _l !== void 0 ? _l : null).catch((error) => {
                            console.error("Background notification failed #missedCallNotification:", error);
                        });
                    }
                }
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result: responseData
                    },
                }));
            }
            catch (error) {
                if (error instanceof NotificationApiService_1.NotificationApiError) {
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
        this.saveWebhookResponse = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7;
            try {
                const decodedData = request === null || request === void 0 ? void 0 : request.body;
                const challenge = ((_b = request === null || request === void 0 ? void 0 : request.query) === null || _b === void 0 ? void 0 : _b["hub.challenge"]) || {};
                yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
                // return response.status(200).send(decodedData);
                //return response.status(200).send(challenge);
                let smsApiResponse = {};
                let serviceType = (_c = request === null || request === void 0 ? void 0 : request.query) === null || _c === void 0 ? void 0 : _c["serviceType"];
                let businessId;
                if (serviceType === null || serviceType === void 0 ? void 0 : serviceType.includes('telegram')) {
                    const [service_type, id] = serviceType.split(':');
                    serviceType = service_type;
                    businessId = id.trim();
                }
                // let serviceType = request.query.["serviceType"].includes('telegram')
                if (serviceType === "telegram") {
                    const type = ((_d = decodedData === null || decodedData === void 0 ? void 0 : decodedData.message) === null || _d === void 0 ? void 0 : _d.text) ? 'Inbound' : 'Outbound';
                    if (type == 'Inbound') {
                        decodedData.omniChannelType = 'telegram';
                        decodedData.businessId = businessId;
                        const fromNumber = businessId;
                        const getOmniInboundSmsData = yield AuthController_1.default.getOmniInboundSmsData(decodedData);
                        decodedData.customData = getOmniInboundSmsData;
                        const getFromNumberData = yield DidController_1.default.getOmniToNumberData(fromNumber);
                        decodedData.customData.from_tenant_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.tenant_uuid;
                        decodedData.customData.from_user_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.user_uuid;
                        decodedData.customData.type = decodedData.omniChannelType;
                    }
                    else {
                        return response.status(200).send(decodedData);
                    }
                }
                if ((decodedData === null || decodedData === void 0 ? void 0 : decodedData.object) === "whatsapp_business_account") {
                    const fromDidNumber = `${CommonHelper_1.default.sanitizePhoneNumber((_k = (_j = (_h = (_g = (_f = (_e = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.changes) === null || _g === void 0 ? void 0 : _g[0]) === null || _h === void 0 ? void 0 : _h.value) === null || _j === void 0 ? void 0 : _j.metadata) === null || _k === void 0 ? void 0 : _k.display_phone_number, false)}`;
                    const type = ((_q = (_p = (_o = (_m = (_l = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _l === void 0 ? void 0 : _l[0]) === null || _m === void 0 ? void 0 : _m.changes) === null || _o === void 0 ? void 0 : _o[0]) === null || _p === void 0 ? void 0 : _p.value) === null || _q === void 0 ? void 0 : _q.messages) ? 'Inbound' : 'Outbound';
                    if (type == 'Inbound') {
                        decodedData.omniChannelType = 'whatsapp';
                        const fromNumber = `${CommonHelper_1.default.sanitizePhoneNumber((_w = (_v = (_u = (_t = (_s = (_r = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _r === void 0 ? void 0 : _r[0]) === null || _s === void 0 ? void 0 : _s.changes) === null || _t === void 0 ? void 0 : _t[0]) === null || _u === void 0 ? void 0 : _u.value) === null || _v === void 0 ? void 0 : _v.metadata) === null || _w === void 0 ? void 0 : _w.display_phone_number, false)}`;
                        const getOmniInboundSmsData = yield AuthController_1.default.getOmniInboundSmsData(decodedData);
                        decodedData.customData = getOmniInboundSmsData;
                        const getFromNumberData = yield DidController_1.default.getOmniToNumberData(fromNumber);
                        decodedData.customData.from_tenant_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.tenant_uuid;
                        decodedData.customData.from_user_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.user_uuid;
                        decodedData.customData.type = decodedData.omniChannelType;
                    }
                    else {
                        return response.status(200).send(challenge);
                    }
                }
                if ((decodedData === null || decodedData === void 0 ? void 0 : decodedData.object) === "page") {
                    const type = ((_y = (_x = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _x === void 0 ? void 0 : _x[0].messaging[0].message) === null || _y === void 0 ? void 0 : _y.text) ? 'Inbound' : 'Outbound';
                    if (type == 'Inbound') {
                        decodedData.omniChannelType = 'facebook';
                        const fromNumber = (_0 = (_z = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _z === void 0 ? void 0 : _z[0]) === null || _0 === void 0 ? void 0 : _0.id; //Facebook Page ID
                        const getOmniInboundSmsData = yield AuthController_1.default.getOmniInboundSmsData(decodedData);
                        decodedData.customData = getOmniInboundSmsData;
                        const getFromNumberData = yield DidController_1.default.getOmniToNumberData(fromNumber);
                        decodedData.customData.from_tenant_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.tenant_uuid;
                        decodedData.customData.from_user_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.user_uuid;
                        decodedData.customData.type = decodedData.omniChannelType;
                    }
                    else {
                        return response.status(200).send(decodedData);
                    }
                }
                if ((decodedData === null || decodedData === void 0 ? void 0 : decodedData.object) === "instagram") {
                    const type = ((_2 = (_1 = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _1 === void 0 ? void 0 : _1[0].messaging[0].message) === null || _2 === void 0 ? void 0 : _2.text) ? 'Inbound' : 'Outbound';
                    if (type == 'Inbound') {
                        decodedData.omniChannelType = 'instagram';
                        const fromNumber = (_4 = (_3 = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _3 === void 0 ? void 0 : _3[0]) === null || _4 === void 0 ? void 0 : _4.id; //Facebook Page ID
                        const getOmniInboundSmsData = yield AuthController_1.default.getOmniInboundSmsData(decodedData);
                        decodedData.customData = getOmniInboundSmsData;
                        const getFromNumberData = yield DidController_1.default.getOmniToNumberData(fromNumber);
                        decodedData.customData.from_tenant_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.tenant_uuid;
                        decodedData.customData.from_user_uuid = getFromNumberData === null || getFromNumberData === void 0 ? void 0 : getFromNumberData.user_uuid;
                        decodedData.customData.type = decodedData.omniChannelType;
                    }
                }
                if (((_5 = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _5 === void 0 ? void 0 : _5.getUser) && ((_6 = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _6 === void 0 ? void 0 : _6.from_tenant_uuid) && ((_7 = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _7 === void 0 ? void 0 : _7.from_user_uuid)) {
                    smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/omni-channel/inbound", "POST", decodedData, // Data if it's a POST request
                    decodedData.customData.getUser);
                    return response.status(200).json(smsApiResponse.data);
                }
                else {
                    return response.status(200).json({ message: "No Data found" });
                }
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.webhookFax = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const decodedData = request === null || request === void 0 ? void 0 : request.body;
                yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
                return response.status(200).send(decodedData);
            }
            catch (error) {
                console.error("SmsController ~ error ~ webhookFax:", error);
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    }
                }));
            }
        });
        this.webhookFaxFailover = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const decodedData = request === null || request === void 0 ? void 0 : request.body;
                yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
                return response.status(200).send(decodedData);
            }
            catch (error) {
                console.error("SmsController ~ error ~ webhookFaxFailover:", error);
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    }
                }));
            }
        });
        this.addOmniChannelSetting = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestData = request.body;
                const omniSettingExist = yield OmniChannelSetting_1.default.findOne({
                    where: {
                        user_uuid: req === null || req === void 0 ? void 0 : req.uuid,
                        company_uuid: req === null || req === void 0 ? void 0 : req.company_uuid,
                        site_uuid: req === null || req === void 0 ? void 0 : req.site_uuid,
                    }
                });
                if (omniSettingExist) {
                    omniSettingExist.channel_setting = requestData === null || requestData === void 0 ? void 0 : requestData.channel_setting;
                    yield omniSettingExist.save();
                }
                else {
                    yield OmniChannelSetting_1.default.create({
                        company_uuid: req === null || req === void 0 ? void 0 : req.company_uuid,
                        site_uuid: req === null || req === void 0 ? void 0 : req.site_uuid,
                        user_uuid: req === null || req === void 0 ? void 0 : req.uuid,
                        channel_setting: requestData === null || requestData === void 0 ? void 0 : requestData.channel_setting
                    });
                }
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                    },
                }));
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.deleteUserData = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const userId = request.query["userId"];
            if (!userId) {
                return response.status(200).send('Please provide UserId');
            }
            return response.status(200).send("true");
        });
        this.saveInstagramWebhookResponse = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b;
            const decodedData = request === null || request === void 0 ? void 0 : request.body;
            const challenge = ((_b = request === null || request === void 0 ? void 0 : request.query) === null || _b === void 0 ? void 0 : _b["hub.challenge"]) || {};
            yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
            return response.status(200).send(challenge);
        });
        this.saveFacebookWebhookResponse = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b;
            const decodedData = request === null || request === void 0 ? void 0 : request.body;
            const challenge = ((_b = request === null || request === void 0 ? void 0 : request.query) === null || _b === void 0 ? void 0 : _b["hub.challenge"]) || {};
            yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
            return response.status(200).send(challenge);
        });
        this.facebookRedirectLink = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const decodedData = request === null || request === void 0 ? void 0 : request.body;
            yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
            return response.status(200).send(decodedData);
        });
        this.saveBrandCampaignWebhookResponse = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const decodedData = request === null || request === void 0 ? void 0 : request.body;
            yield WebhookModel_1.default.create({ response: JSON.stringify(decodedData) });
            yield SmsApiService_1.SmsApiService.callSmsApi("brand/webhook/set-identity-status", "POST", decodedData);
            return response.status(200).send("success");
        });
        this.createBrand = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/create", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.creatBrandCampaign = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/campaign-create", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getBrandList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/list", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getCampaignBrandList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/campaign-list", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.deleteBrand = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/delete", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.deleteCampaignBrand = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/campaign-delete", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getUsecase = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("get-all-usecase", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getMnoBrandQulificationUsecase = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("mno-check-brand-qulification-usecase", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.tenDlcBrandVerified = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("ten-dlc/brand-verified", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getResellerBrandList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/reseller-list", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.deleteResellerBrand = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/reseller-delete", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.addResellerBrand = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("brand/reseller-create", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.getConnectivityPartners = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("get-connectivity-partners", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.integrateSocialMediaChannel = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/integrate/social-media-channel", "POST", payload, // Data if it's a POST request
                req);
                return response.status(200).json(smsApiResponse.data);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.omniChannelList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b;
            try {
                const req = request.auth;
                const payload = request.body;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/omni-channel-list", "POST", payload, // Data if it's a POST request
                req);
                const responseData = smsApiResponse.data;
                const channels = (_b = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _b === void 0 ? void 0 : _b.result;
                if (Array.isArray(channels)) {
                    const normalizeOmniNumber = (value) => value === undefined || value === null
                        ? ""
                        : String(value).trim().replace(/[\s-]+/g, "");
                    const omniNumbers = [
                        ...new Set(channels
                            .map((channel) => normalizeOmniNumber(channel === null || channel === void 0 ? void 0 : channel.omni_number))
                            .filter(Boolean)),
                    ];
                    const channelErrors = omniNumbers.length
                        ? yield OmniChannel_1.default.findAll({
                            where: {
                                company_uuid: req.company_uuid,
                                omni_number: { [sequelize_1.Op.in]: omniNumbers },
                            },
                            attributes: ["omni_number", "error_code", "error_message"],
                            raw: true,
                        })
                        : [];
                    const errorsByOmniNumber = new Map(channelErrors.map((channel) => [
                        normalizeOmniNumber(channel.omni_number),
                        channel,
                    ]));
                    responseData.data.result = channels.map((channel) => {
                        var _b, _c, _d, _e;
                        const channelError = errorsByOmniNumber.get(normalizeOmniNumber(channel === null || channel === void 0 ? void 0 : channel.omni_number));
                        return Object.assign(Object.assign({}, channel), { error_code: (_c = (_b = channelError === null || channelError === void 0 ? void 0 : channelError.error_code) !== null && _b !== void 0 ? _b : channel === null || channel === void 0 ? void 0 : channel.error_code) !== null && _c !== void 0 ? _c : null, error_message: (_e = (_d = channelError === null || channelError === void 0 ? void 0 : channelError.error_message) !== null && _d !== void 0 ? _d : channel === null || channel === void 0 ? void 0 : channel.error_message) !== null && _e !== void 0 ? _e : null });
                    });
                }
                return response.status(200).json(responseData);
            }
            catch (error) {
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.smsWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e;
            try {
                const req = request.auth;
                const payload = request.body;
                yield WebhookModel_1.default.create({ response: JSON.stringify(payload) });
                let smsApiResponse;
                smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms", "POST", payload, req);
                yield WebhookModel_1.default.create({
                    response: JSON.stringify(smsApiResponse === null || smsApiResponse === void 0 ? void 0 : smsApiResponse.data)
                });
                if ((payload === null || payload === void 0 ? void 0 : payload.dlrStatus) === 'Delivered') {
                    let smsChargeDetail = (_d = (_c = (_b = smsApiResponse === null || smsApiResponse === void 0 ? void 0 : smsApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result) === null || _d === void 0 ? void 0 : _d.data;
                    const companyUuid = String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.companyId) || "").trim();
                    const undeductedCharge = CompanyUsageBillingHelper_1.default.normalizeCharge(smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.messageCost);
                    const destinationCountry = String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.destinationCountry) || "").trim().toUpperCase();
                    const messageMime = String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.messageMimeType) || "SMS").toUpperCase();
                    // plan-sms-allowance: a delivered message takes one of the plan's free texts
                    // first; only when none is left does it cost money.
                    const coveredByAllowance = companyUuid && undeductedCharge > 0
                        ? yield SmsAllowanceHelper.consumeDelivered(companyUuid, messageMime, destinationCountry)
                        : false;
                    if (companyUuid && undeductedCharge > 0 && !coveredByAllowance) {
                        const company = yield Company_1.default.findOne({
                            where: { uuid: companyUuid },
                            attributes: ["allow_sms_countries"],
                        });
                        const allowedSmsCountries = Array.isArray(company === null || company === void 0 ? void 0 : company.allow_sms_countries)
                            ? company.allow_sms_countries
                            : [];
                        const allowCredits = allowedSmsCountries.some((country) => String((country === null || country === void 0 ? void 0 : country.country_code_iso2) || "").trim().toUpperCase()
                            === destinationCountry);
                        yield CompanyUsageBillingHelper_1.default.reserve(companyUuid, undeductedCharge, messageMime, allowCredits);
                    }
                }
                return response.status(200).json((_e = smsApiResponse === null || smsApiResponse === void 0 ? void 0 : smsApiResponse.data) !== null && _e !== void 0 ? _e : { success: true });
            }
            catch (error) {
                yield WebhookModel_1.default.create({
                    response: JSON.stringify({ fatalError: error === null || error === void 0 ? void 0 : error.message })
                });
                if (error instanceof SmsApiService_1.SmsApiError) {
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
        this.notificationPush = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c;
            try {
                const requestData = request.body;
                const normalizedDomain = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.domain) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
                const normalizedExtension = String((_c = requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== null && _c !== void 0 ? _c : "").trim();
                const domain = normalizedDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0].toLowerCase();
                const dbName = domain
                    ? domain.startsWith("mcm_")
                        ? domain
                        : `mcm_${domain.replace(/\.mycountrymobile\.com$/i, "")}`
                    : "";
                const company = yield Company_1.default.findOne({
                    attributes: ["uuid", "db_name"],
                    where: { db_name: dbName },
                });
                if (!company) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found for provided domain",
                        },
                    }));
                }
                const extensionValue = Number(normalizedExtension);
                const extensionCondition = Number.isNaN(extensionValue) ? normalizedExtension : extensionValue;
                const user = yield User_1.default.findOne({
                    attributes: ["uuid", "company_uuid", "extension", "caller_id"],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            required: false,
                            attributes: [
                                "uuid",
                                "company_uuid",
                                "user_uuid",
                                "extension",
                                "device_id",
                                "device_token",
                                "device_type",
                                "device_token_voip",
                                "created_at",
                            ],
                            where: {
                                device_type: {
                                    [sequelize_1.Op.in]: ["A", "I"],
                                },
                            },
                        },
                    ],
                    where: {
                        extension: extensionCondition,
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                    },
                });
                if (!user) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "User not found for provided domain and extension",
                        },
                    }));
                }
                requestData.user = user;
                const notificationApiResponse = yield NotificationApiService_1.NotificationApiService.callNotificationApi("notification/push", "POST", requestData);
                return response.status(200).json(notificationApiResponse.data);
            }
            catch (error) {
                if (error instanceof NotificationApiService_1.NotificationApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    },
                }));
            }
        });
        this.normalPushNotification = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _b, _c, _d, _e;
            try {
                let requestData = request.body;
                const source = (requestData === null || requestData === void 0 ? void 0 : requestData.source) ? requestData === null || requestData === void 0 ? void 0 : requestData.source : "CONNECT";
                const normalizedDomain = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.domain) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
                const normalizedExtension = String((_c = requestData === null || requestData === void 0 ? void 0 : requestData.extension) !== null && _c !== void 0 ? _c : "").trim();
                const domain = normalizedDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0].toLowerCase();
                const dbName = domain
                    ? domain.startsWith("mcm_")
                        ? domain
                        : `mcm_${domain.replace(/\.mycountrymobile\.com$/i, "")}`
                    : "";
                const company = yield Company_1.default.findOne({
                    attributes: ["uuid", "db_name"],
                    where: { db_name: dbName },
                });
                if (!company) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found for provided domain",
                        },
                    }));
                }
                const extensionValue = Number(normalizedExtension);
                const extensionCondition = Number.isNaN(extensionValue) ? normalizedExtension : extensionValue;
                const user = yield User_1.default.findOne({
                    attributes: ["uuid", "company_uuid", "extension", "caller_id"],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            required: false,
                            attributes: [
                                "uuid",
                                "company_uuid",
                                "user_uuid",
                                "extension",
                                "device_id",
                                "device_token",
                                "device_type",
                                "device_token_voip",
                                "created_at",
                            ],
                            where: {
                                device_type: {
                                    [sequelize_1.Op.in]: ["A", "I"],
                                },
                            },
                        },
                    ],
                    where: {
                        extension: extensionCondition,
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                    },
                });
                if (!user) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "User not found for provided domain and extension",
                        },
                    }));
                }
                requestData.user = user;
                const settings = user.settings || {};
                settings.notification_settings = settings.notification_settings || {};
                if (!((_d = user === null || user === void 0 ? void 0 : user.settings) === null || _d === void 0 ? void 0 : _d.notification_settings[requestData.type])) {
                    settings.notification_settings[requestData.type] = {
                        email: false,
                        socket: false,
                        sms: false,
                        push: (requestData === null || requestData === void 0 ? void 0 : requestData.title) ? true : false
                    };
                }
                user.settings = settings;
                const notificationPayload = {
                    type: requestData === null || requestData === void 0 ? void 0 : requestData.type,
                    device_notification: {
                        service_type: 'FIREBASE',
                        data: {
                            user,
                            source: source,
                            chatId: requestData === null || requestData === void 0 ? void 0 : requestData.chatId,
                            title: requestData === null || requestData === void 0 ? void 0 : requestData.title,
                            body: requestData === null || requestData === void 0 ? void 0 : requestData.body
                        }
                    }
                };
                const finalNotificationPayload = { notification_payload: notificationPayload, notification_settings: (_e = user === null || user === void 0 ? void 0 : user.settings) === null || _e === void 0 ? void 0 : _e.notification_settings };
                const notificationApiResponse = yield NotificationApiService_1.NotificationApiService.callNotificationApi("notification/send", "POST", finalNotificationPayload, // Data if it's a POST request
                user);
                return response.status(200).json(notificationApiResponse.data);
            }
            catch (error) {
                if (error instanceof NotificationApiService_1.NotificationApiError) {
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
                            message: `Internal server error: ${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    getOmniSetting(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, site_uuid } = req.auth;
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", } = req.body;
            const limit = parseInt(length, 25) || 25;
            const offset = (parseInt(page, 25) - 1) * limit;
            // Build query options
            const queryOptions = {
                where: Object.assign({ company_uuid }, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["company_uuid"], // Exclude company_uuid from the result
                },
            };
            // Execute query
            const sites = yield OmniChannelSetting_1.default.findAndCountAll(queryOptions);
            // Return the result
            return res.status(200).send(new ResponseModel_1.ResponseModel(Object.assign({ success: true }, ({
                message: "Success",
                data: yield (0, paginate_1.paginate)(req, sites, { limit, page: parseInt(page) })
            }))));
        });
    }
    getOmniList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, site_uuid } = req.auth;
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", } = req.body;
            const limit = parseInt(length, 25) || 25;
            const offset = (parseInt(page, 25) - 1) * limit;
            // Build query options
            const queryOptions = {
                where: Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: ["uuid", "name", "omni_number", "username", "type", "company_uuid", "site_uuid", "number_app_id", "waba_id", "verified_name"], // Exclude company_uuid from the result
            };
            // Execute query
            const sites = yield OmniChannel_1.default.findAndCountAll(queryOptions);
            const rows = sites.rows.map((row) => {
                const channel = row.toJSON();
                if (String(channel.type || "").toLowerCase() === "whatsapp") {
                    channel.number_app_id = channel.waba_id;
                }
                return channel;
            });
            // Return the result
            return res.status(200).send(new ResponseModel_1.ResponseModel(Object.assign({ success: true }, ({
                message: "Success",
                data: yield (0, paginate_1.paginate)(req, { count: sites.count, rows }, { limit, page: parseInt(page) })
            }))));
        });
    }
    static buildOrganisationAssetUrl(storedPath) {
        const normalizedPath = String(storedPath !== null && storedPath !== void 0 ? storedPath : "").trim();
        if (!normalizedPath) {
            return null;
        }
        return `${process.env.API_URL}/${normalizedPath}`;
    }
    static sendNotificationByWebsiteUuid(requestedData_1, email_1, website_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (requestedData, email, website_uuid, res = null, req = null) {
            var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4;
            try {
                const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
                if (!normalizedWebsiteUuid) {
                    throw new Error("website_uuid is required to send notification.");
                }
                const websiteSettings = yield Organisation_1.default.findOne({
                    attributes: [
                        "uuid",
                        "domain",
                        "email_provider",
                        "sendgrid_api_key",
                        "username",
                        "password",
                        "sender_email",
                        "no_reply_email",
                        "large_logo",
                        "copyrights",
                        "address",
                        "regards",
                        "invoice_email",
                        "primary_color",
                        "secondary_color",
                        "facebook_link",
                        "facebook_logo",
                        "linkedin_link",
                        "linkedin_logo",
                        "twitter_link",
                        "twitter_logo",
                        "youtube_link",
                        "youtube_logo",
                        "app_store_link",
                        "app_store_logo",
                        "google_play_link",
                        "google_play_logo",
                    ],
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                });
                if (!websiteSettings) {
                    throw new Error(`Website settings not found for website_uuid ${normalizedWebsiteUuid}.`);
                }
                const company = yield Company_1.default.findOne({
                    attributes: ["uuid", "name"],
                    where: {
                        website_uuid: normalizedWebsiteUuid,
                    },
                });
                const getWebsiteUrl = (company === null || company === void 0 ? void 0 : company.uuid) ? yield CommonHelper_1.default.getWebsiteUrl(company.uuid) : "";
                const notification_settings = {};
                notification_settings[requestedData.type] = {
                    email: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) ? true : false,
                    socket: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.socket_notification) ? true : false,
                    sms: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.sms_notification) ? true : false,
                    push: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.push_notification) ? true : false,
                };
                const smtpDetails = {
                    username: (_b = websiteSettings.username) !== null && _b !== void 0 ? _b : null,
                    password: websiteSettings.password ? yield CommonHelper_1.default.decrypt(websiteSettings.password) : null,
                    sender_email: (_c = websiteSettings.sender_email) !== null && _c !== void 0 ? _c : null,
                    no_reply_email: (_d = websiteSettings.no_reply_email) !== null && _d !== void 0 ? _d : null,
                };
                const sendgridDetails = {
                    sendgrid_api_key: websiteSettings.sendgrid_api_key ? yield CommonHelper_1.default.decrypt(websiteSettings.sendgrid_api_key) : null,
                    sender_email: (_e = websiteSettings.sender_email) !== null && _e !== void 0 ? _e : null,
                    no_reply_email: (_f = websiteSettings.no_reply_email) !== null && _f !== void 0 ? _f : null,
                };
                const emailProvider = websiteSettings.email_provider === "SMTP" ? "SMTP" : "SENDGRID";
                const defaultLogoUrl = (_g = _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.large_logo)) !== null && _g !== void 0 ? _g : "";
                const requestedIp = req ? yield CommonHelper_1.default.getClientIp(req) : null;
                const ipGeolocation = req ? yield CommonHelper_1.default.getClientIpGeolocation(req, requestedIp) : null;
                const emailNotificationData = Object.assign(Object.assign({}, ((_j = (_h = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _h === void 0 ? void 0 : _h.data) !== null && _j !== void 0 ? _j : {})), { to_email: email, logo_url: defaultLogoUrl || "", website_url: getWebsiteUrl, year: new Date().getFullYear(), project_name: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.regards, company_name: (_k = company === null || company === void 0 ? void 0 : company.name) !== null && _k !== void 0 ? _k : null, copyrights: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.copyrights, address: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.address, location: (_l = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.location) !== null && _l !== void 0 ? _l : "United States", invoice_email: (_m = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.invoice_email) !== null && _m !== void 0 ? _m : null, 
                    // support_email: websiteSettings?.domain == "acepeak.com" ? "support@acepeak.com" : "support@mycountrymobile.com",
                    support_email: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.invoice_email, primary_color: (_o = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.primary_color) !== null && _o !== void 0 ? _o : null, secondary_color: (_p = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.secondary_color) !== null && _p !== void 0 ? _p : null, facebook_link: (_q = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.facebook_link) !== null && _q !== void 0 ? _q : null, facebook_logo: _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.facebook_logo), linkedin_link: (_r = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.linkedin_link) !== null && _r !== void 0 ? _r : null, linkedin_logo: _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.linkedin_logo), twitter_link: (_s = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.twitter_link) !== null && _s !== void 0 ? _s : null, twitter_logo: _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.twitter_logo), youtube_link: (_t = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.youtube_link) !== null && _t !== void 0 ? _t : null, youtube_logo: _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.youtube_logo), app_store_link: (_u = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.app_store_link) !== null && _u !== void 0 ? _u : null, app_store_logo: _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.app_store_logo), google_play_link: (_v = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.google_play_link) !== null && _v !== void 0 ? _v : null, google_play_logo: _a.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.google_play_logo), requested_ip: requestedIp, ip_geolocation: ipGeolocation !== null && ipGeolocation !== void 0 ? ipGeolocation : "Unknown" });
                const notificationPayload = {
                    type: requestedData === null || requestedData === void 0 ? void 0 : requestedData.type,
                    email_notification: {
                        service_type: emailProvider,
                        data: {
                            to: email,
                            subject: (_w = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _w === void 0 ? void 0 : _w.subject,
                            body: (_x = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _x === void 0 ? void 0 : _x.body,
                            template: (_y = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _y === void 0 ? void 0 : _y.template,
                            data: emailNotificationData,
                            template_folder: "UCAAS",
                            smtp_details: smtpDetails,
                            sendgrid_details: sendgridDetails,
                        },
                    },
                    socket_notification: {
                        service_type: "SOCKET",
                        data: (_z = requestedData === null || requestedData === void 0 ? void 0 : requestedData.socket_notification) === null || _z === void 0 ? void 0 : _z.data,
                    },
                    sms_notification: {
                        service_type: "DIDWW",
                        data: {
                            to: null,
                            body: (_2 = (_1 = (_0 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.sms_notification) === null || _0 === void 0 ? void 0 : _0.data) === null || _1 === void 0 ? void 0 : _1.body) !== null && _2 !== void 0 ? _2 : null,
                        },
                    },
                };
                const finalNotificationPayload = {
                    notification_payload: notificationPayload,
                    notification_settings,
                };
                const notificationApiResponse = yield NotificationApiService_1.NotificationApiService.callNotificationApi("notification/send", "POST", finalNotificationPayload);
                return (_4 = (_3 = notificationApiResponse === null || notificationApiResponse === void 0 ? void 0 : notificationApiResponse.data) === null || _3 === void 0 ? void 0 : _3.data) === null || _4 === void 0 ? void 0 : _4.result;
            }
            catch (error) {
                console.error("SmsController.sendNotificationByWebsiteUuid failed:", error);
                if (res) {
                    if (error instanceof NotificationApiService_1.NotificationApiError) {
                        return res.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    return res.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    static sendNotification(requestedData_1, email_1) {
        return __awaiter(this, arguments, void 0, function* (requestedData, email, res = null, req = null, company_uuid = null) {
            var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7, _8, _9, _10, _11, _12, _13;
            try {
                const normalizedEmail = String(email !== null && email !== void 0 ? email : "").trim();
                const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
                const websiteSettingsAttributes = [
                    "uuid",
                    "domain",
                    "email_provider",
                    "sendgrid_api_key",
                    "username",
                    "password",
                    "sender_email",
                    "no_reply_email",
                    "large_logo",
                    "copyrights",
                    "address",
                    "regards",
                    "invoice_email",
                    "primary_color",
                    "secondary_color",
                    "facebook_link",
                    "facebook_logo",
                    "linkedin_link",
                    "linkedin_logo",
                    "twitter_link",
                    "twitter_logo",
                    "youtube_link",
                    "youtube_logo",
                    "app_store_link",
                    "app_store_logo",
                    "google_play_link",
                    "google_play_logo",
                ];
                const userWhere = {
                    email: normalizedEmail,
                };
                if (normalizedCompanyUuid) {
                    userWhere.company_uuid = normalizedCompanyUuid;
                }
                let user = yield User_1.default.findOne({
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "site_uuid",
                        "role",
                        "role_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "caller_id",
                        "extension",
                        "notification_settings",
                        "settings",
                        "status",
                        "holiday_start_date",
                        "holiday_end_date",
                        "created_at",
                    ],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            required: false,
                            attributes: [
                                "uuid",
                                "company_uuid",
                                "user_uuid",
                                "extension",
                                "device_id",
                                "device_token",
                                "device_type",
                                "device_token_voip",
                                "created_at",
                            ],
                        },
                        {
                            model: Company_1.default,
                            as: "company",
                            required: false,
                            attributes: ["uuid", "website_uuid", "name"],
                            include: [
                                {
                                    model: Organisation_1.default,
                                    as: "websiteSettings",
                                    required: false,
                                    attributes: websiteSettingsAttributes,
                                },
                            ],
                        },
                    ],
                    where: userWhere,
                });
                let resolvedCompany = null;
                let notification_settings = {};
                if (user) {
                    user = user.get({ plain: true });
                    resolvedCompany = (_b = user === null || user === void 0 ? void 0 : user.company) !== null && _b !== void 0 ? _b : null;
                    /* The column is flat (`{ voicemail: {...}, ... }`); rows written before
                       3 Sep 2026 carry the old one-level wrapper. Either way this becomes
                       the object notification-api reads, and an event the person never
                       chose gets every channel this payload carries - the rule that was
                       always applied here. */
                    user.notification_settings = (0, notificationSettings_1.notificationSettingsForSend)(user.notification_settings, requestedData.type, requestedData);
                }
                if (!resolvedCompany && normalizedCompanyUuid) {
                    resolvedCompany = yield Company_1.default.findOne({
                        attributes: ["uuid", "website_uuid", "name"],
                        where: {
                            uuid: normalizedCompanyUuid,
                        },
                        include: [
                            {
                                model: Organisation_1.default,
                                as: "websiteSettings",
                                required: false,
                                attributes: websiteSettingsAttributes,
                            },
                        ],
                    });
                    resolvedCompany = resolvedCompany ? resolvedCompany.get({ plain: true }) : null;
                }
                if (!user) {
                    notification_settings[requestedData.type] = {
                        email: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) ? true : false,
                        socket: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.socket_notification) ? true : false,
                        sms: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.sms_notification) ? true : false,
                        push: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.push_notification) ? true : false
                    };
                }
                if (normalizedCompanyUuid && !resolvedCompany) {
                    throw new Error(`Company not found for company_uuid ${normalizedCompanyUuid}.`);
                }
                const resolvedWebsiteSettings = (_c = resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.websiteSettings) !== null && _c !== void 0 ? _c : null;
                const getWebsiteUrl = (resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.uuid) ? yield CommonHelper_1.default.getWebsiteUrl(resolvedCompany.uuid) : "";
                const smtpDetails = resolvedWebsiteSettings
                    ? {
                        username: (_d = resolvedWebsiteSettings.username) !== null && _d !== void 0 ? _d : null,
                        password: resolvedWebsiteSettings.password ? yield CommonHelper_1.default.decrypt(resolvedWebsiteSettings.password) : null,
                        sender_email: (_e = resolvedWebsiteSettings.sender_email) !== null && _e !== void 0 ? _e : null,
                        no_reply_email: (_f = resolvedWebsiteSettings.no_reply_email) !== null && _f !== void 0 ? _f : null,
                    }
                    : null;
                const sendgridDetails = resolvedWebsiteSettings
                    ? {
                        sendgrid_api_key: resolvedWebsiteSettings.sendgrid_api_key ? yield CommonHelper_1.default.decrypt(resolvedWebsiteSettings.sendgrid_api_key) : null,
                        sender_email: (_g = resolvedWebsiteSettings.sender_email) !== null && _g !== void 0 ? _g : null,
                        no_reply_email: (_h = resolvedWebsiteSettings.no_reply_email) !== null && _h !== void 0 ? _h : null,
                    }
                    : null;
                const emailProvider = (resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.email_provider) === "SMTP" ? "SMTP" : "SENDGRID";
                const defaultLogoUrl = (_j = _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.large_logo)) !== null && _j !== void 0 ? _j : "";
                const requestedIp = req ? yield CommonHelper_1.default.getClientIp(req) : null;
                const ipGeolocation = req ? yield CommonHelper_1.default.getClientIpGeolocation(req, requestedIp) : null;
                const emailNotificationData = Object.assign(Object.assign({}, ((_l = (_k = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _k === void 0 ? void 0 : _k.data) !== null && _l !== void 0 ? _l : {})), { to_email: (_m = user === null || user === void 0 ? void 0 : user.email) !== null && _m !== void 0 ? _m : normalizedEmail, logo_url: defaultLogoUrl || "", website_url: getWebsiteUrl, year: new Date().getFullYear(), project_name: resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.regards, company_name: (_o = resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.name) !== null && _o !== void 0 ? _o : null, copyrights: resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.copyrights, address: resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.address, location: (_p = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.location) !== null && _p !== void 0 ? _p : "United States", invoice_email: (_q = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.invoice_email) !== null && _q !== void 0 ? _q : null, support_email: resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.invoice_email, primary_color: (_r = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.primary_color) !== null && _r !== void 0 ? _r : null, secondary_color: (_s = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.secondary_color) !== null && _s !== void 0 ? _s : null, facebook_link: (_t = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.facebook_link) !== null && _t !== void 0 ? _t : null, facebook_logo: _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.facebook_logo), linkedin_link: (_u = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.linkedin_link) !== null && _u !== void 0 ? _u : null, linkedin_logo: _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.linkedin_logo), twitter_link: (_v = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.twitter_link) !== null && _v !== void 0 ? _v : null, twitter_logo: _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.twitter_logo), youtube_link: (_w = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.youtube_link) !== null && _w !== void 0 ? _w : null, youtube_logo: _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.youtube_logo), app_store_link: (_x = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.app_store_link) !== null && _x !== void 0 ? _x : null, app_store_logo: _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.app_store_logo), google_play_link: (_y = resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.google_play_link) !== null && _y !== void 0 ? _y : null, google_play_logo: _a.buildOrganisationAssetUrl(resolvedWebsiteSettings === null || resolvedWebsiteSettings === void 0 ? void 0 : resolvedWebsiteSettings.google_play_logo), requested_ip: requestedIp, ip_geolocation: ipGeolocation !== null && ipGeolocation !== void 0 ? ipGeolocation : "Unknown" });
                const notificationPayload = {
                    type: requestedData === null || requestedData === void 0 ? void 0 : requestedData.type,
                    email_notification: {
                        service_type: emailProvider,
                        data: {
                            to: (_z = user === null || user === void 0 ? void 0 : user.email) !== null && _z !== void 0 ? _z : normalizedEmail,
                            subject: (_0 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _0 === void 0 ? void 0 : _0.subject,
                            body: (_1 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _1 === void 0 ? void 0 : _1.body,
                            template: (_2 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email_notification) === null || _2 === void 0 ? void 0 : _2.template,
                            data: emailNotificationData,
                            template_folder: 'UCAAS',
                            smtp_details: smtpDetails,
                            sendgrid_details: sendgridDetails
                        },
                    },
                    socket_notification: {
                        service_type: 'SOCKET',
                        data: (_3 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.socket_notification) === null || _3 === void 0 ? void 0 : _3.data
                    },
                    sms_notification: {
                        service_type: ((_4 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.sms_notification) === null || _4 === void 0 ? void 0 : _4.service_type) || 'DIDWW',
                        data: {
                            to: (_7 = (_6 = (_5 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.sms_notification) === null || _5 === void 0 ? void 0 : _5.data) === null || _6 === void 0 ? void 0 : _6.to) !== null && _7 !== void 0 ? _7 : user === null || user === void 0 ? void 0 : user.phone,
                            body: (_9 = (_8 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.sms_notification) === null || _8 === void 0 ? void 0 : _8.data) === null || _9 === void 0 ? void 0 : _9.body
                        }
                    },
                    // device_notification: {
                    //     service_type: 'FIREBASE',
                    //     data: user
                    // },
                };
                const finalNotificationPayload = {
                    notification_payload: notificationPayload,
                    notification_settings: (_11 = (_10 = requestedData === null || requestedData === void 0 ? void 0 : requestedData.notification_settings) !== null && _10 !== void 0 ? _10 : user === null || user === void 0 ? void 0 : user.notification_settings) !== null && _11 !== void 0 ? _11 : notification_settings,
                };
                const notificationApiResponse = yield NotificationApiService_1.NotificationApiService.callNotificationApi("notification/send", "POST", finalNotificationPayload, // Data if it's a POST request
                user);
                const notificationResponse = (_13 = (_12 = notificationApiResponse === null || notificationApiResponse === void 0 ? void 0 : notificationApiResponse.data) === null || _12 === void 0 ? void 0 : _12.data) === null || _13 === void 0 ? void 0 : _13.result;
                return notificationResponse;
            }
            catch (error) {
                if (res) {
                    if (error instanceof NotificationApiService_1.NotificationApiError) {
                        return res.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                            },
                        }));
                    }
                    else {
                        return res.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
                throw error;
            }
        });
    }
}
exports.SmsController = SmsController;
_a = SmsController;
/* MCM_PERSON_NOTIFY_V1: tell the number's owner a text arrived, by their own
   My Account > Notifications > "SMS Notifications" choices: e-mail (from, to,
   the first 160 characters), in-app, mobile. The page keeps the "text me
   about a text" toggle disabled for this event, so sms is never asked for. */
SmsController.notifyInboundSms = (owner, decodedData, dbName) => __awaiter(void 0, void 0, void 0, function* () {
    var _b;
    const from = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR) || "").trim();
    const to = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) || "").trim();
    const text = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT) || "");
    const extension = String((owner === null || owner === void 0 ? void 0 : owner.extension) || "").trim();
    const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
    const notes = [];
    const devices = Array.isArray(owner === null || owner === void 0 ? void 0 : owner.devices)
        ? owner.devices.map((d) => (d && d.dataValues) ? d.dataValues : d).filter((d) => d && d.device_token) : [];
    const choice = personNotify.personChoice(owner === null || owner === void 0 ? void 0 : owner.notification_settings, "sms");
    const plan = personNotify.deliveryPlan(choice, { email: owner === null || owner === void 0 ? void 0 : owner.email, extension, accountPhone: "", hasDevice: devices.length > 0 });
    plan.sms = false; // never text a person about a text
    let companyName = "";
    try {
        const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "name", "db_name"] });
        companyName = String((company === null || company === void 0 ? void 0 : company.name) || "");
        if (!dbName)
            dbName = String((company === null || company === void 0 ? void 0 : company.db_name) || "");
    }
    catch (e) {
        notes.push(`company lookup failed: ${e.message}`);
    }
    const domain = String((owner === null || owner === void 0 ? void 0 : owner.domain) || personNotify.tenantDomain(dbName) || "");
    const name = `${(owner === null || owner === void 0 ? void 0 : owner.first_name) || ""} ${(owner === null || owner === void 0 ? void 0 : owner.last_name) || ""}`.trim() || "there";
    const portal = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\/+$/, "");
    const snippet = personNotify.preview(text, 160);
    const html = [
        `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
        `<p>Hi ${personNotify.escapeHtml(name)}, you have a new text message.</p>`,
        `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${personNotify.escapeHtml(from || "unknown")}</td></tr>`,
        `<tr><td style="padding:2px 12px 2px 0"><b>To</b></td><td>${personNotify.escapeHtml(to)}</td></tr>`,
        `<tr><td style="padding:2px 12px 2px 0"><b>Received</b></td><td>${personNotify.escapeHtml(new Date().toUTCString())}</td></tr></table>`,
        `<p style="white-space:pre-wrap;border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0">${personNotify.escapeHtml(snippet || "(no text)")}</p>`,
        `<p><a href="${portal}/messenger">Reply in the portal</a> (Messages).</p>`,
        `<p style="color:#5A6572;font-size:13px">${personNotify.escapeHtml(companyName)} &middot; My Country Mobile</p>`,
        `</div>`,
    ].join("");
    const sent = yield personNotify.sendPersonNotification({
        type: "sms",
        plan,
        to: String((owner === null || owner === void 0 ? void 0 : owner.email) || "").trim(),
        companyUuid,
        email: { subject: `New text message from ${from || "unknown"}`, html },
        socket: personNotify.socketData({
            type: "sms", domain, extension, from: from || "unknown", did: to, time: new Date().toISOString(),
            userUuid: owner === null || owner === void 0 ? void 0 : owner.uuid, companyUuid, message: snippet,
        }),
        push: { title: `Text from ${from || "unknown"}`, body: snippet || "(no text)", user: { uuid: owner === null || owner === void 0 ? void 0 : owner.uuid, devices } },
    });
    notes.push(`person's choice: ${choice.saved ? "saved" : "default"}`);
    if ((_b = plan.why) === null || _b === void 0 ? void 0 : _b.length)
        notes.push(...plan.why);
    /*MCM_LOG_REDACTION_V1*/ console.log(`[SMS_NOTIFY] inbound to=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(to)} ext=${extension || "?"} from=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from || "unknown")} ${sent}${notes.length ? " (" + notes.join("; ") + ")" : ""}`);
    return sent;
});
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
