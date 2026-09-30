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
Object.defineProperty(exports, "__esModule", { value: true });
const database_1 = require("../config/database");
const ThrowException_1 = __importDefault(require("../errors/ThrowException"));
const Card_1 = __importDefault(require("../models/Card"));
const Company_1 = __importDefault(require("../models/Company"));
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const Plan_1 = __importDefault(require("../models/Plan"));
const QueueAgentModel_1 = __importDefault(require("../models/QueueAgentModel"));
const Role_1 = __importDefault(require("../models/Role"));
const Site_1 = __importDefault(require("../models/Site"));
const User_1 = __importDefault(require("../models/User"));
const Organisation_1 = __importDefault(require("../models/Admin/Organisation"));
const CalendarApiService_1 = require("../services/CalendarApiService");
const TenantApiService_1 = require("../services/TenantApiService");
const VideoApiService_1 = require("../services/VideoApiService");
const utils_1 = require("../utils");
const commonUtils_1 = require("../utils/commonUtils");
const logger_1 = require("../utils/logger");
const crypto = __importStar(require("crypto"));
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const google_libphonenumber_1 = require("google-libphonenumber");
const moment_timezone_1 = __importDefault(require("moment-timezone"));
const sequelize_1 = require("sequelize");
const sms_length_1 = require("sms-length");
const stripe_1 = __importDefault(require("stripe"));
const axios_1 = __importDefault(require("axios"));
const DidwwHelper_1 = require("./DidwwHelper");
const didHelper_1 = require("./didHelper");
const didInventory_1 = require("./didInventory");
const uuid_1 = require("uuid");
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const SocketApiService_1 = require("../services/SocketApiService");
const inputSecurity_1 = require("../utils/inputSecurity");
require("dotenv").config();
const getPlanLabel = (duration) => {
    const durationMap = {
        1: "MONTHLY",
        3: "QUARTERLY",
        6: "HALF-YEARLY",
        12: "YEARLY",
    };
    return durationMap[duration] || "UNKNOWN";
};
class CommonHelper {
    static calculateSegments(message) {
        const segment = (0, sms_length_1.count)(message || "");
        return {
            encoding: segment === null || segment === void 0 ? void 0 : segment.encoding,
            segmentSize: segment === null || segment === void 0 ? void 0 : segment.characterPerMessage,
            segments: segment === null || segment === void 0 ? void 0 : segment.messages,
        };
    }
    static sha1(value) {
        return crypto.createHash("sha1").update(value).digest("hex").toUpperCase();
    }
    static isBreachedPassword(password) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (!password) {
                return false;
            }
            const hash = CommonHelper.sha1(password);
            const cachedResult = CommonHelper.breachedPasswordCache.get(hash);
            if (cachedResult !== undefined) {
                return cachedResult;
            }
            const prefix = hash.slice(0, 5);
            const suffix = hash.slice(5);
            try {
                const response = yield axios_1.default.get(`https://api.pwnedpasswords.com/range/${prefix}`, {
                    headers: {
                        "Add-Padding": "true",
                        "User-Agent": process.env.APP_NAME || "MCM-Default-API",
                    },
                    responseType: "text",
                    timeout: 5000,
                    transformResponse: [(data) => data],
                });
                const breached = String((_a = response.data) !== null && _a !== void 0 ? _a : "")
                    .split("\n")
                    .some((line) => {
                    const [hashSuffix] = line.split(":");
                    return (hashSuffix === null || hashSuffix === void 0 ? void 0 : hashSuffix.trim().toUpperCase()) === suffix;
                });
                CommonHelper.breachedPasswordCache.set(hash, breached);
                return breached;
            }
            catch (error) {
                console.error("CommonHelper ~ isBreachedPassword ~ HIBP check failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                return false;
            }
        });
    }
    static sanitizeWebsiteDomain(domain) {
        const trimmedDomain = String(domain !== null && domain !== void 0 ? domain : "").trim().replace(/\/+$/, "");
        if (!trimmedDomain) {
            return "";
        }
        if (/^https?:\/\//i.test(trimmedDomain)) {
            return trimmedDomain;
        }
        return trimmedDomain.replace(/^[-./\s]+/, "");
    }
    static isLocalWebsiteDomain(domain) {
        return /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0)(:\d+)?(?:\/|$)/i.test(domain);
    }
    static probeWebsiteProtocol(domain, protocol) {
        return new Promise((resolve) => {
            const client = protocol === "https" ? https : http;
            let settled = false;
            const finish = (result) => {
                if (!settled) {
                    settled = true;
                    resolve(result);
                }
            };
            const request = client.get(`${protocol}://${domain}`, (response) => {
                response.resume();
                finish(true);
            });
            request.setTimeout(3000, () => {
                request.destroy();
                finish(false);
            });
            request.on("error", () => {
                finish(false);
            });
        });
    }
    static normalizeWebsiteUrl(domain) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedDomain = CommonHelper.sanitizeWebsiteDomain(domain);
            if (!normalizedDomain) {
                return "";
            }
            if (/^https?:\/\//i.test(normalizedDomain)) {
                return normalizedDomain;
            }
            if (CommonHelper.isLocalWebsiteDomain(normalizedDomain)) {
                return `http://${normalizedDomain}`;
            }
            const hasHttps = yield CommonHelper.probeWebsiteProtocol(normalizedDomain, "https");
            if (hasHttps) {
                return `https://${normalizedDomain}`;
            }
            const hasHttp = yield CommonHelper.probeWebsiteProtocol(normalizedDomain, "http");
            if (hasHttp) {
                return `http://${normalizedDomain}`;
            }
            return `https://${normalizedDomain}`;
        });
    }
    static getWebsiteUrl(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            if (!company_uuid) {
                throw new Error("company_uuid is required.");
            }
            const company = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "domain", "sub_domain"],
                        required: false,
                    },
                ],
            });
            const companyWebsiteDomain = ((_a = company === null || company === void 0 ? void 0 : company.websiteSettings) === null || _a === void 0 ? void 0 : _a.sub_domain) || ((_b = company === null || company === void 0 ? void 0 : company.websiteSettings) === null || _b === void 0 ? void 0 : _b.domain);
            if (companyWebsiteDomain) {
                return yield CommonHelper.normalizeWebsiteUrl(companyWebsiteDomain);
            }
            const websiteSettings = yield Organisation_1.default.findOne({
                where: {
                    uuid: (company === null || company === void 0 ? void 0 : company.website_uuid) || company_uuid,
                },
                attributes: ["uuid", "domain", "sub_domain"],
            });
            return yield CommonHelper.normalizeWebsiteUrl((websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.sub_domain) || (websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.domain));
        });
    }
    static getStripeDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: [
                        "uuid",
                        "stripe_account_name",
                        "stripe_publish_key",
                        "stripe_secret_key",
                        "stripe_webhook_secret",
                    ],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: [
                                "uuid",
                                "stripe_account_name",
                                "stripe_publish_key",
                                "stripe_secret_key",
                                "stripe_webhook_secret",
                            ],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            const stripeAccountName = String((_b = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.stripe_account_name) !== null && _b !== void 0 ? _b : "").trim();
            const stripePublishKey = String((_c = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.stripe_publish_key) !== null && _c !== void 0 ? _c : "").trim();
            const encryptedStripeSecretKey = String((_d = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.stripe_secret_key) !== null && _d !== void 0 ? _d : "").trim();
            const encryptedStripeWebhookSecret = String((_e = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.stripe_webhook_secret) !== null && _e !== void 0 ? _e : "").trim();
            let stripeSecretKey = encryptedStripeSecretKey;
            let stripeWebhookSecret = encryptedStripeWebhookSecret;
            if (stripeSecretKey) {
                try {
                    stripeSecretKey = yield CommonHelper.decrypt(stripeSecretKey);
                }
                catch (error) {
                    console.error(`Failed to decrypt stripe_secret_key for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            if (stripeWebhookSecret) {
                try {
                    stripeWebhookSecret = yield CommonHelper.decrypt(stripeWebhookSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt stripe_webhook_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                stripe_account_name: stripeAccountName,
                stripe_publish_key: stripePublishKey,
                stripe_secret_key: stripeSecretKey,
                stripe_webhook_secret: stripeWebhookSecret,
            };
        });
    }
    static getTelnyxDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "telnyx_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "telnyx_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.telnyx_details)) {
                return null;
            }
            const telnyxDetails = websiteSettings.telnyx_details;
            const encryptedTelnyxApiKey = String((_b = telnyxDetails.telnyx_api_key) !== null && _b !== void 0 ? _b : "").trim();
            let telnyxApiKey = encryptedTelnyxApiKey;
            if (telnyxApiKey) {
                try {
                    telnyxApiKey = yield CommonHelper.decrypt(telnyxApiKey);
                }
                catch (error) {
                    console.error(`Failed to decrypt telnyx_details.telnyx_api_key for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                telnyx_api_key: String(telnyxApiKey !== null && telnyxApiKey !== void 0 ? telnyxApiKey : "").trim(),
                telnyx_fax_connection_id: String((_c = telnyxDetails.telnyx_fax_connection_id) !== null && _c !== void 0 ? _c : "").trim(),
            };
        });
    }
    static getHubspotDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "hubspot_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "hubspot_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.hubspot_details)) {
                return null;
            }
            const hubspotDetails = websiteSettings.hubspot_details;
            const encryptedClientSecret = String((_b = hubspotDetails.client_secret) !== null && _b !== void 0 ? _b : "").trim();
            const encryptedDeveloperApiKey = String((_c = hubspotDetails.developer_api_key) !== null && _c !== void 0 ? _c : "").trim();
            let clientSecret = encryptedClientSecret;
            let developerApiKey = encryptedDeveloperApiKey;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt hubspot_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            if (developerApiKey) {
                try {
                    developerApiKey = yield CommonHelper.decrypt(developerApiKey);
                }
                catch (error) {
                    console.error(`Failed to decrypt hubspot_details.developer_api_key for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                app_id: String((_d = hubspotDetails.app_id) !== null && _d !== void 0 ? _d : "").trim(),
                client_id: String((_e = hubspotDetails.client_id) !== null && _e !== void 0 ? _e : "").trim(),
                client_secret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
                developer_api_key: String(developerApiKey !== null && developerApiKey !== void 0 ? developerApiKey : "").trim(),
            };
        });
    }
    static getZohoDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "zoho_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "zoho_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.zoho_details)) {
                return null;
            }
            const zohoDetails = websiteSettings.zoho_details;
            const encryptedClientSecret = String((_b = zohoDetails.client_secret) !== null && _b !== void 0 ? _b : "").trim();
            let clientSecret = encryptedClientSecret;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt zoho_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                client_id: String((_c = zohoDetails.client_id) !== null && _c !== void 0 ? _c : "").trim(),
                client_secret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
            };
        });
    }
    static getMondayDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e, _f;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "monday_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "monday_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.monday_details)) {
                return null;
            }
            const mondayDetails = websiteSettings.monday_details;
            const encryptedClientSecret = String((_b = mondayDetails.client_secret) !== null && _b !== void 0 ? _b : "").trim();
            const encryptedSigningSecret = String((_c = mondayDetails.signing_secret) !== null && _c !== void 0 ? _c : "").trim();
            let clientSecret = encryptedClientSecret;
            let signingSecret = encryptedSigningSecret;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt monday_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            if (signingSecret) {
                try {
                    signingSecret = yield CommonHelper.decrypt(signingSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt monday_details.signing_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                client_id: String((_d = mondayDetails.client_id) !== null && _d !== void 0 ? _d : "").trim(),
                client_secret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
                signing_secret: String(signingSecret !== null && signingSecret !== void 0 ? signingSecret : "").trim(),
                app_id: String((_e = mondayDetails.app_id) !== null && _e !== void 0 ? _e : "").trim(),
                app_slug: String((_f = mondayDetails.app_slug) !== null && _f !== void 0 ? _f : "").trim(),
            };
        });
    }
    static getPipedriveDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "pipedrive_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "pipedrive_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.pipedrive_details)) {
                return null;
            }
            const pipedriveDetails = websiteSettings.pipedrive_details;
            const encryptedClientSecret = String((_b = pipedriveDetails.client_secret) !== null && _b !== void 0 ? _b : "").trim();
            let clientSecret = encryptedClientSecret;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt pipedrive_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                client_id: String((_c = pipedriveDetails.client_id) !== null && _c !== void 0 ? _c : "").trim(),
                client_secret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
            };
        });
    }
    static getZenddeskDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "zenddesk_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "zenddesk_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.zenddesk_details)) {
                return null;
            }
            const zenddeskDetails = websiteSettings.zenddesk_details;
            const encryptedClientSecret = String((_b = zenddeskDetails.client_secret) !== null && _b !== void 0 ? _b : "").trim();
            let clientSecret = encryptedClientSecret;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt zenddesk_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                domain: String((_c = zenddeskDetails.domain) !== null && _c !== void 0 ? _c : "").trim().replace(/\/+$/, ""),
                client_id: String((_d = zenddeskDetails.client_id) !== null && _d !== void 0 ? _d : "").trim(),
                client_secret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
            };
        });
    }
    static getSalesforceDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "salesforce_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "salesforce_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.salesforce_details)) {
                return null;
            }
            const salesforceDetails = websiteSettings.salesforce_details;
            const encryptedClientSecret = String((_b = salesforceDetails.client_secret) !== null && _b !== void 0 ? _b : "").trim();
            let clientSecret = encryptedClientSecret;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt salesforce_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                client_id: String((_c = salesforceDetails.client_id) !== null && _c !== void 0 ? _c : "").trim(),
                client_secret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
            };
        });
    }
    static getCrmDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            const crmAttributes = [
                "uuid",
                "salesforce_details",
                "zenddesk_details",
                "pipedrive_details",
                "monday_details",
                "zoho_details",
                "hubspot_details",
                "azure_details",
            ];
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: crmAttributes,
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: crmAttributes,
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            const decryptCrmSecret = (encryptedValue, secretPath) => __awaiter(this, void 0, void 0, function* () {
                const secretValue = String(encryptedValue !== null && encryptedValue !== void 0 ? encryptedValue : "").trim();
                if (!secretValue) {
                    return "";
                }
                try {
                    return yield CommonHelper.decrypt(secretValue);
                }
                catch (error) {
                    console.error(`Failed to decrypt ${secretPath} for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                    return secretValue;
                }
            });
            const buildClientSecretDetails = (details, detailsKey) => __awaiter(this, void 0, void 0, function* () {
                var _a;
                if (!details) {
                    return null;
                }
                return {
                    client_id: String((_a = details.client_id) !== null && _a !== void 0 ? _a : "").trim(),
                    client_secret: yield decryptCrmSecret(details.client_secret, `${detailsKey}.client_secret`),
                };
            });
            const hubspotDetails = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.hubspot_details;
            const mondayDetails = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.monday_details;
            const zenddeskDetails = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.zenddesk_details;
            const azureDetails = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.azure_details;
            return {
                salesforce_details: yield buildClientSecretDetails(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.salesforce_details, "salesforce_details"),
                zenddesk_details: zenddeskDetails
                    ? {
                        domain: String((_b = zenddeskDetails.domain) !== null && _b !== void 0 ? _b : "").trim().replace(/\/+$/, ""),
                        client_id: String((_c = zenddeskDetails.client_id) !== null && _c !== void 0 ? _c : "").trim(),
                        client_secret: yield decryptCrmSecret(zenddeskDetails.client_secret, "zenddesk_details.client_secret"),
                    }
                    : null,
                pipedrive_details: yield buildClientSecretDetails(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.pipedrive_details, "pipedrive_details"),
                monday_details: mondayDetails
                    ? {
                        client_id: String((_d = mondayDetails.client_id) !== null && _d !== void 0 ? _d : "").trim(),
                        client_secret: yield decryptCrmSecret(mondayDetails.client_secret, "monday_details.client_secret"),
                        signing_secret: yield decryptCrmSecret(mondayDetails.signing_secret, "monday_details.signing_secret"),
                        app_id: String((_e = mondayDetails.app_id) !== null && _e !== void 0 ? _e : "").trim(),
                        app_slug: String((_f = mondayDetails.app_slug) !== null && _f !== void 0 ? _f : "").trim(),
                    }
                    : null,
                zoho_details: yield buildClientSecretDetails(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.zoho_details, "zoho_details"),
                hubspot_details: hubspotDetails
                    ? {
                        app_id: String((_g = hubspotDetails.app_id) !== null && _g !== void 0 ? _g : "").trim(),
                        client_id: String((_h = hubspotDetails.client_id) !== null && _h !== void 0 ? _h : "").trim(),
                        client_secret: yield decryptCrmSecret(hubspotDetails.client_secret, "hubspot_details.client_secret"),
                        developer_api_key: yield decryptCrmSecret(hubspotDetails.developer_api_key, "hubspot_details.developer_api_key"),
                    }
                    : null,
                azure_details: azureDetails
                    ? {
                        clientId: String((_j = azureDetails.clientId) !== null && _j !== void 0 ? _j : "").trim(),
                        authority: String((_k = azureDetails.authority) !== null && _k !== void 0 ? _k : "").trim(),
                        clientSecret: yield decryptCrmSecret(azureDetails.clientSecret, "azure_details.clientSecret"),
                    }
                    : null,
            };
        });
    }
    static getAiDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "ai_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "ai_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "ai_details"],
                });
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.ai_details)) {
                return null;
            }
            const aiDetails = websiteSettings.ai_details;
            const decryptSecret = (fieldName) => __awaiter(this, void 0, void 0, function* () {
                var _a;
                const encryptedValue = String((_a = aiDetails[fieldName]) !== null && _a !== void 0 ? _a : "").trim();
                if (!encryptedValue) {
                    return "";
                }
                try {
                    return yield CommonHelper.decrypt(encryptedValue);
                }
                catch (error) {
                    console.error(`Failed to decrypt ai_details.${String(fieldName)} for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                    return encryptedValue;
                }
            });
            return {
                llm_provider: String((_b = aiDetails.llm_provider) !== null && _b !== void 0 ? _b : "").trim(),
                chat_model: String((_c = aiDetails.chat_model) !== null && _c !== void 0 ? _c : "").trim(),
                embedding_model: String((_d = aiDetails.embedding_model) !== null && _d !== void 0 ? _d : "").trim(),
                stt_provider: String((_e = aiDetails.stt_provider) !== null && _e !== void 0 ? _e : "").trim(),
                stt_model: String((_f = aiDetails.stt_model) !== null && _f !== void 0 ? _f : "").trim(),
                tts_provider: String((_g = aiDetails.tts_provider) !== null && _g !== void 0 ? _g : "").trim(),
                tts_model: String((_h = aiDetails.tts_model) !== null && _h !== void 0 ? _h : "").trim(),
                llm_azure_endpoint: String((_j = aiDetails.llm_azure_endpoint) !== null && _j !== void 0 ? _j : "").trim(),
                llm_azure_api_version: String((_k = aiDetails.llm_azure_api_version) !== null && _k !== void 0 ? _k : "").trim(),
                llm_azure_key: yield decryptSecret("llm_azure_key"),
                llm_gemini_key: yield decryptSecret("llm_gemini_key"),
                stt_azure_region: String((_l = aiDetails.stt_azure_region) !== null && _l !== void 0 ? _l : "").trim(),
                stt_azure_key: yield decryptSecret("stt_azure_key"),
                stt_google_credentials: yield decryptSecret("stt_google_credentials"),
                stt_deepgram_key: yield decryptSecret("stt_deepgram_key"),
                tts_azure_region: String((_m = aiDetails.tts_azure_region) !== null && _m !== void 0 ? _m : "").trim(),
                tts_azure_key: yield decryptSecret("tts_azure_key"),
                tts_google_credentials: yield decryptSecret("tts_google_credentials"),
            };
        });
    }
    static getGoogleDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "google_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "google_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "google_details"],
                });
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.google_details)) {
                return null;
            }
            return websiteSettings.google_details;
        });
    }
    static getAzureDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "azure_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "azure_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "azure_details"],
                });
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.azure_details)) {
                return null;
            }
            const azureDetails = websiteSettings.azure_details;
            const encryptedClientSecret = String((_b = azureDetails.clientSecret) !== null && _b !== void 0 ? _b : "").trim();
            let clientSecret = encryptedClientSecret;
            if (clientSecret) {
                try {
                    clientSecret = yield CommonHelper.decrypt(clientSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt azure_details.clientSecret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                clientId: String((_c = azureDetails.clientId) !== null && _c !== void 0 ? _c : "").trim(),
                authority: String((_d = azureDetails.authority) !== null && _d !== void 0 ? _d : "").trim(),
                clientSecret: String(clientSecret !== null && clientSecret !== void 0 ? clientSecret : "").trim(),
            };
        });
    }
    static getOmniDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
            const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
            if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
                throw new Error("Either company_uuid or website_uuid is required.");
            }
            let websiteSettings = null;
            if (normalizedWebsiteUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedWebsiteUuid,
                    },
                    attributes: ["uuid", "omni_details"],
                });
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "website_uuid"],
                    include: [
                        {
                            association: "websiteSettings",
                            attributes: ["uuid", "omni_details"],
                            required: false,
                        },
                    ],
                });
                websiteSettings = (_a = company === null || company === void 0 ? void 0 : company.websiteSettings) !== null && _a !== void 0 ? _a : null;
            }
            if (!websiteSettings && normalizedCompanyUuid) {
                websiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    attributes: ["uuid", "omni_details"],
                });
            }
            if (!(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.omni_details)) {
                return null;
            }
            const omniDetails = websiteSettings.omni_details;
            const encryptedMetaAppSecret = String((_b = omniDetails.meta_app_secret) !== null && _b !== void 0 ? _b : "").trim();
            const encryptedWebhookVerifyToken = String((_c = omniDetails.webhook_verify_token) !== null && _c !== void 0 ? _c : "").trim();
            const encryptedSystemToken = String((_d = omniDetails.system_token) !== null && _d !== void 0 ? _d : "").trim();
            let metaAppSecret = encryptedMetaAppSecret;
            let webhookVerifyToken = encryptedWebhookVerifyToken;
            let systemToken = encryptedSystemToken;
            if (metaAppSecret) {
                try {
                    metaAppSecret = yield CommonHelper.decrypt(metaAppSecret);
                }
                catch (error) {
                    console.error(`Failed to decrypt omni_details.meta_app_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            if (webhookVerifyToken) {
                try {
                    webhookVerifyToken = yield CommonHelper.decrypt(webhookVerifyToken);
                }
                catch (error) {
                    console.error(`Failed to decrypt omni_details.webhook_verify_token for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            if (systemToken) {
                try {
                    systemToken = yield CommonHelper.decrypt(systemToken);
                }
                catch (error) {
                    console.error(`Failed to decrypt omni_details.system_token for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            return {
                meta_app_id: String((_e = omniDetails.meta_app_id) !== null && _e !== void 0 ? _e : "").trim(),
                meta_app_secret: String(metaAppSecret !== null && metaAppSecret !== void 0 ? metaAppSecret : "").trim(),
                meta_graph_url: String((_f = omniDetails.meta_graph_url) !== null && _f !== void 0 ? _f : "").trim(),
                webhook_verify_token: String(webhookVerifyToken !== null && webhookVerifyToken !== void 0 ? webhookVerifyToken : "").trim(),
                system_token: String(systemToken !== null && systemToken !== void 0 ? systemToken : "").trim(),
                meta_oauth_version: String((_g = omniDetails.meta_oauth_version) !== null && _g !== void 0 ? _g : "").trim(),
                meta_business_id: String((_h = omniDetails.meta_business_id) !== null && _h !== void 0 ? _h : "").trim(),
                meta_config_id_whatsapp: String((_j = omniDetails.meta_config_id_whatsapp) !== null && _j !== void 0 ? _j : "").trim(),
                meta_config_id_instagram: String((_k = omniDetails.meta_config_id_instagram) !== null && _k !== void 0 ? _k : "").trim(),
                meta_config_id_messenger: String((_l = omniDetails.meta_config_id_messenger) !== null && _l !== void 0 ? _l : "").trim(),
            };
        });
    }
    static convertToLocal(utcTime, timezone = "America/Adak") {
        const localTime = moment_timezone_1.default.utc(utcTime).tz(timezone);
        return localTime.format("YYYY-MM-DD hh:mm:ss A");
    }
    static generateUniqueTimeString() {
        return __awaiter(this, void 0, void 0, function* () {
            const currentTime = (0, moment_timezone_1.default)().unix();
            const randomPart = Math.floor(Math.random() * 90) + 10;
            return `${randomPart.toString()}${currentTime.toString()}`;
        });
    }
    static toUtcConversion(dateValue_1) {
        return __awaiter(this, arguments, void 0, function* (dateValue, timezoneName = "America/Adak") {
            return moment_timezone_1.default.tz(dateValue, "YYYY-MM-DD HH:mm:ss", timezoneName).utc().toDate();
        });
    }
    static sanitizePhoneNumber(number, googleVerify = true) {
        try {
            if (number && number !== "") {
                let phoneNumber = String(number).replace(/[^0-9]/g, "").trim();
                phoneNumber = (phoneNumber * 1).toString();
                // const regexCode = /^(?:[0-9] ?){10,13}[0-9]$/;
                const regexCode = /^\d{10,14}$/;
                if (phoneNumber.match(regexCode) !== null) {
                    phoneNumber = `+${phoneNumber}`;
                    if (googleVerify) {
                        const parsedNumber = CommonHelper.phoneUtil.parse(phoneNumber);
                        const isValid = CommonHelper.phoneUtil.isValidNumber(parsedNumber);
                        if (!isValid) {
                            throw new Error("Please enter a valid phone number");
                        }
                    }
                    return phoneNumber;
                }
                else {
                    throw new Error("Please enter a valid phone number");
                }
            }
            else {
                return null;
            }
        }
        catch (error) {
            throw new Error(error === null || error === void 0 ? void 0 : error.message);
        }
    }
    static addPlusIfNotExist(number) {
        if (typeof number !== "string") {
            return "";
        }
        ;
        let cleaned = number.trim().replace(/[^\d+]/g, "");
        cleaned = cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
        return cleaned;
    }
    static normalizePurchasedDidNumber(number) {
        var _a;
        const rawNumber = String(number !== null && number !== void 0 ? number : "").trim();
        if (!rawNumber) {
            return "";
        }
        const plusParts = rawNumber
            .split("+")
            .map((part) => part.replace(/\D/g, ""))
            .filter(Boolean);
        let normalized = "";
        if (plusParts.length >= 2) {
            const prefix = plusParts[0];
            const remainder = plusParts.slice(1).join("");
            if (prefix && remainder.startsWith(prefix)) {
                normalized = `+${remainder}`;
            }
            else if (remainder.length >= 10) {
                normalized = `+${remainder}`;
            }
            else {
                normalized = `+${plusParts.join("")}`;
            }
        }
        else {
            const digitsOnly = rawNumber.replace(/\D/g, "");
            normalized = digitsOnly ? `+${digitsOnly}` : "";
        }
        if (!normalized) {
            return "";
        }
        try {
            return (_a = CommonHelper.sanitizePhoneNumber(normalized, false)) !== null && _a !== void 0 ? _a : normalized;
        }
        catch (_b) {
            return normalized;
        }
    }
    static removeSpaces(value) {
        if (value === null || value === undefined) {
            return value;
        }
        if (typeof value !== "string") {
            return value;
        }
        return value.replace(/\s+/g, "");
    }
    static calculateDeductCost(totalCost_1, day_1, remainingDays_1) {
        return __awaiter(this, arguments, void 0, function* (totalCost, day, remainingDays, type = null) {
            const perDayCost = totalCost / day;
            let proratedCost = 0;
            if (type == "DID") {
                const amount = perDayCost * remainingDays;
                proratedCost = Number(Math.round(amount * 100) / 100);
            }
            else {
                proratedCost = Number((perDayCost * remainingDays).toFixed(2));
            }
            return proratedCost > 0 && proratedCost < 0.51 ? 0.51 : proratedCost;
        });
    }
    static getKeyAndIV(secret) {
        return __awaiter(this, void 0, void 0, function* () {
            const key = crypto.createHash("sha256").update(secret).digest(); // 32 bytes
            const iv = key.subarray(0, 16); // First 16 bytes of the key as IV
            return { key, iv };
        });
    }
    static encrypt(text) {
        return __awaiter(this, void 0, void 0, function* () {
            const { key, iv } = yield this.getKeyAndIV(process.env.CRYPTO_SECRET);
            const cipher = crypto.createCipheriv(this.algorithm, key, iv);
            let encrypted = cipher.update(String(text), "utf8", "base64");
            encrypted += cipher.final("base64");
            return encrypted.replace(/\//g, "_").replace(/\+/g, "-").replace(/=+$/, "");
        });
    }
    static decrypt(encryptedText) {
        return __awaiter(this, void 0, void 0, function* () {
            const { key, iv } = yield this.getKeyAndIV(process.env.CRYPTO_SECRET);
            const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
            let encryptedTextBase64 = String(encryptedText).replace(/_/g, "/").replace(/-/g, "+");
            const padLength = 4 - (encryptedTextBase64.length % 4);
            if (padLength < 4) {
                encryptedTextBase64 += "=".repeat(padLength);
            }
            let decrypted = decipher.update(String(encryptedTextBase64), "base64", "utf8");
            decrypted += decipher.final("utf8");
            return decrypted;
        });
    }
    static generateUUIDv5(value) {
        const namespace = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
        const uniqueString = `${value.trim()}`;
        return (0, uuid_1.v5)(uniqueString.toLowerCase(), namespace);
    }
    static defaultGeneralSettings(data) {
        return __awaiter(this, void 0, void 0, function* () { });
    }
    static generateCallForwarding(_a) {
        return __awaiter(this, arguments, void 0, function* ({ first_name, last_name, extension, phone, }) {
            const fullName = `${first_name} ${last_name}`;
            return {
                forward_calls: {
                    enabled: false,
                    type: "VOICEMAIL",
                    label: fullName,
                    value: String(extension),
                    name: fullName,
                    personal: true,
                    type_label: "Send to Voicemail",
                    value_label: "Select",
                },
                dnd: false,
                incoming_calls: {
                    type: "simultaneously",
                    enabled: true,
                    device_options: [
                        {
                            type: "web",
                            status: true,
                            label: "3 times / 15 secs",
                            value: String(extension),
                            name: fullName,
                            timeout: "15",
                            isDefault: false,
                        },
                        {
                            type: "mobile",
                            status: true,
                            label: "3 times / 15 secs",
                            value: String(extension),
                            name: fullName,
                            timeout: "15",
                            isDefault: false,
                        },
                        {
                            type: "pstn",
                            status: true,
                            label: "3 times / 15 secs",
                            value: String(extension),
                            name: fullName,
                            timeout: "15",
                            isDefault: false,
                        },
                    ],
                    failure_action: {
                        type: "VOICEMAIL",
                        label: fullName,
                        value: String(extension),
                        enabled: true,
                        personal: true,
                        type_label: "Send to Voicemail",
                        value_label: "My Voicemail",
                    },
                },
                outgoing_calls: {
                    region: "",
                    enabled: false,
                    ring_out: true,
                    default_fax_id: "",
                    default_text_id: "",
                    default_caller_id: null,
                },
            };
        });
    }
    static generateDefaultGeneralSetting(getCountryInfo_1, fullName_1, user_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (getCountryInfo, fullName, user_uuid, extension = null, user = null) {
            var _a, _b, _c;
            const fallbackTimezone = "America/Adak";
            let timezoneValue = fallbackTimezone;
            const countryCode = String((_a = getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.alpha2code) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
            if (countryCode) {
                const countryTimezone = String((_c = (_b = moment_timezone_1.default.tz.zonesForCountry(countryCode)) === null || _b === void 0 ? void 0 : _b[0]) !== null && _c !== void 0 ? _c : "").trim();
                if (countryTimezone) {
                    timezoneValue = countryTimezone;
                }
            }
            return {
                role: {
                    label: user === null || user === void 0 ? void 0 : user.role,
                    value: user === null || user === void 0 ? void 0 : user.role_uuid,
                },
                group: {
                    label: "",
                    value: "",
                },
                recording: {
                    on_demand: {
                        enabled: false,
                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                        recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                    },
                    automatic: {
                        enabled: false,
                        label: "All",
                        value: "all",
                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                    },
                },
                operational_hours: {
                    regional: {
                        country: {
                            name: getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.countryname,
                            label: getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.countryname,
                            value: getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.countryname,
                        },
                        timezone: {
                            label: timezoneValue,
                            value: timezoneValue,
                        },
                        country_code: {
                            name: getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.countryname,
                            label: `${getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.countryname} (+${getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.countryprefix})`,
                            value: getCountryInfo === null || getCountryInfo === void 0 ? void 0 : getCountryInfo.alpha2code,
                        },
                        time_format: 12,
                    },
                    type: "24_hours",
                    value: {
                        monday: {
                            open: true,
                            start: "10:00",
                            end: "23:00",
                            is_checked: false,
                        },
                        tuesday: {
                            open: true,
                            start: "10:00",
                            end: "23:00",
                            is_checked: false,
                        },
                        wednesday: {
                            open: true,
                            start: "10:00",
                            end: "23:00",
                            is_checked: false,
                        },
                        thursday: {
                            open: true,
                            start: "10:00",
                            end: "23:00",
                            is_checked: false,
                        },
                        friday: {
                            open: true,
                            start: "10:00",
                            end: "23:00",
                            is_checked: false,
                        },
                        saturday: {
                            open: false,
                            start: "",
                            end: "",
                            is_checked: false,
                        },
                        sunday: {
                            open: false,
                            start: "",
                            end: "",
                            is_checked: false,
                        },
                    },
                    holidays: [],
                    closed_hour_action: {
                        type: "VOICEMAIL",
                        label: fullName,
                        value: extension !== null && extension !== void 0 ? extension : null,
                        enabled: true,
                        personal: true,
                        type_label: "Send to Voicemail",
                        value_label: "Select",
                    },
                },
                voicemail_pin: {
                    users: [],
                    value: "",
                    /*MCM_VM_TEXT_NO_SEED*/ /* voicemail_to_text deliberately NOT seeded (15 Sep 2026):
                       a seeded 'NO' read as the person's own choice and switched
                       voicemail-to-text off for everyone. Unset = the company rule decides. */
                },
                display_number: {
                    incoming: {
                        label: "Yes",
                        value: true,
                    },
                    masking: {
                        type: "N",
                        label: "None",
                        value: "",
                    },
                    show_number_if_blocked: "NO",
                },
            };
        });
    }
    static getPlanLabel(duration) {
        const durationMap = {
            1: "MONTHLY",
            3: "QUARTERLY",
            6: "HALF-YEARLY",
            12: "YEARLY",
        };
        return durationMap[duration] || "UNKNOWN";
    }
    static getPlanAiFreeMinutes(plan, planDuration) {
        const multiplier = Number(planDuration) === 12 ? 12 : 1;
        const getAllowance = (value) => {
            const allowance = Number(value !== null && value !== void 0 ? value : 0);
            return Number.isFinite(allowance) && allowance > 0 ? allowance * multiplier : 0;
        };
        return {
            ai_message_free_reply: getAllowance(plan === null || plan === void 0 ? void 0 : plan.ai_message_free_reply),
            ai_call_free_minutes: getAllowance(plan === null || plan === void 0 ? void 0 : plan.ai_call_free_minutes),
            free_sms: getAllowance(plan === null || plan === void 0 ? void 0 : plan.free_sms), // plan-sms-allowance
            free_mms: getAllowance(plan === null || plan === void 0 ? void 0 : plan.free_outbound_mms),
        };
    }
    static buyDidProcess(didIds, data) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y;
            let responseObj = {
                created_dids: [],
            };
            try {
                if ((0, inputSecurity_1.hasHtmlMarkup)((_a = data === null || data === void 0 ? void 0 : data.requestedData) === null || _a === void 0 ? void 0 : _a.name)) {
                    responseObj.success = false;
                    responseObj.message = "DID name cannot contain HTML markup.";
                    return responseObj;
                }
                for (const currentDidId of didIds) {
                    /* Ours already? Then there is nothing to order. A number on
                       our own shelf has been removed from the carrier's
                       available list, so findDID below would 404 for it - this
                       is what made an inventory number fail at payment. Claim
                       it and build the same row the carrier path builds. */
                    const stockRow = yield (0, didInventory_1.claimFromInventory)(currentDidId, data === null || data === void 0 ? void 0 : data.company_uuid);
                    if (stockRow) {
                        const stockDid = {
                            company_uuid: data === null || data === void 0 ? void 0 : data.company_uuid,
                            created_by: data === null || data === void 0 ? void 0 : data.user_uuid,
                            did_number: CommonHelper.sanitizePhoneNumber(stockRow.did_number, false),
                            did_country: stockRow.country_iso || ((data === null || data === void 0 ? void 0 : data.requestedData) || {}).country,
                            did_city: stockRow.area_name || "",
                            did_state: stockRow.region_name || "",
                            did_name: (((data === null || data === void 0 ? void 0 : data.requestedData) || {}).name) || stockRow.did_number,
                            site_uuid: (((data === null || data === void 0 ? void 0 : data.requestedData) || {}).site) || "",
                            buy_date: (0, utils_1.formatDate)(),
                            renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
                            monthly_cost: Number(stockRow.monthly_cost || 0),
                            setup_cost: Number(stockRow.setup_cost || 0),
                            did_type: stockRow.did_type === "tollfree" ? "T" : "L",
                            type: "P",
                        };
                        const createdStockDid = yield DIDNumber_1.default.create(stockDid);
                        responseObj.created_dids.push({
                            uuid: (createdStockDid === null || createdStockDid === void 0 ? void 0 : createdStockDid.uuid) || null,
                            did_number: (createdStockDid === null || createdStockDid === void 0 ? void 0 : createdStockDid.did_number) || null,
                        });
                        continue;
                    }
                    // Check availability
                    const findValue = yield (0, didHelper_1.findDID)(currentDidId);
                    // Place order
                    const orderValue = yield (0, didHelper_1.placeDidOrder)(findValue.id, findValue.sku);
                    yield (0, commonUtils_1.sleep)(1000);
                    if ((_b = orderValue === null || orderValue === void 0 ? void 0 : orderValue.data) === null || _b === void 0 ? void 0 : _b.id) {
                        const responseDidFilter = yield (0, didHelper_1.callDidwwGetRequest)(`?filter[order.id]=${(_c = orderValue === null || orderValue === void 0 ? void 0 : orderValue.data) === null || _c === void 0 ? void 0 : _c.id}`);
                        const didUniqueId = (_e = (_d = responseDidFilter === null || responseDidFilter === void 0 ? void 0 : responseDidFilter.data) === null || _d === void 0 ? void 0 : _d[0]) === null || _e === void 0 ? void 0 : _e.id;
                        const didNumber = (_g = (_f = responseDidFilter === null || responseDidFilter === void 0 ? void 0 : responseDidFilter.data) === null || _f === void 0 ? void 0 : _f[0]) === null || _g === void 0 ? void 0 : _g.attributes.number;
                        if (!didNumber) {
                            responseObj.success = false;
                            responseObj.message =
                                "We're unable to process the purchase for this DID number";
                            return responseObj;
                        }
                        // const addTrunkValue = await addTrunk(didUniqueId); //commented APR-P
                    }
                    // Create DIDNumber
                    const didNumber = {
                        company_uuid: data === null || data === void 0 ? void 0 : data.company_uuid,
                        created_by: data === null || data === void 0 ? void 0 : data.user_uuid,
                        //did_number: `${CommonHelper.addPlusIfNotExist(findValue?.number)}`,
                        did_number: CommonHelper.sanitizePhoneNumber(findValue === null || findValue === void 0 ? void 0 : findValue.number, false),
                        did_country: data === null || data === void 0 ? void 0 : data.requestedData.country,
                        did_city: (_l = (_j = (_h = data === null || data === void 0 ? void 0 : data.requestedData) === null || _h === void 0 ? void 0 : _h.did_city) !== null && _j !== void 0 ? _j : (_k = data === null || data === void 0 ? void 0 : data.requestedData) === null || _k === void 0 ? void 0 : _k.city) !== null && _l !== void 0 ? _l : "",
                        did_state: (_q = (_o = (_m = data === null || data === void 0 ? void 0 : data.requestedData) === null || _m === void 0 ? void 0 : _m.did_state) !== null && _o !== void 0 ? _o : (_p = data === null || data === void 0 ? void 0 : data.requestedData) === null || _p === void 0 ? void 0 : _p.state) !== null && _q !== void 0 ? _q : "",
                        did_name: (_s = (_r = data === null || data === void 0 ? void 0 : data.requestedData) === null || _r === void 0 ? void 0 : _r.name) !== null && _s !== void 0 ? _s : findValue === null || findValue === void 0 ? void 0 : findValue.number,
                        site_uuid: (_u = (_t = data === null || data === void 0 ? void 0 : data.requestedData) === null || _t === void 0 ? void 0 : _t.site) !== null && _u !== void 0 ? _u : "",
                        buy_date: (0, utils_1.formatDate)(),
                        renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
                        monthly_cost: 0.0,
                        setup_cost: 0.0,
                        did_type: (_w = (0, commonUtils_1.getDidTypeRequestData)((_v = data === null || data === void 0 ? void 0 : data.requestedData) === null || _v === void 0 ? void 0 : _v.did_type)) !== null && _w !== void 0 ? _w : "L",
                        type: "P",
                        //  status: "N",
                    };
                    const createdDid = yield DIDNumber_1.default.create(didNumber);
                    responseObj.created_dids.push({
                        uuid: (_x = createdDid === null || createdDid === void 0 ? void 0 : createdDid.uuid) !== null && _x !== void 0 ? _x : null,
                        did_number: (_y = createdDid === null || createdDid === void 0 ? void 0 : createdDid.did_number) !== null && _y !== void 0 ? _y : null,
                    });
                    // successCount++;
                }
                responseObj.success = true;
                responseObj.message = "DID Number bought successfully!";
                return responseObj;
            }
            catch (error) {
                console.error("ERROR===========>", error);
                responseObj.success = false;
                responseObj.message = error === null || error === void 0 ? void 0 : error.message;
                return responseObj;
            }
        });
    }
    // reservation quantity
    // data: [
    //   {
    //     reservation_id: null,
    //     available_did_id: '49483dbb-c61e-4293-a7db-c0c4eeb6f9cd',
    //     sku_id: '2fa25d53-a6f0-4d81-b1fc-5872a6384016',
    //     quantity: 1,
    //     provider: 'didww',
    //     did_number: null,
    //     setup_price: '0.00',
    //     monthly_price: '12.00',
    //     order_id: 255
    //   }
    // ]
    //into table
    static addDidNumber(datas, requestedData, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
            let responseObj = {
                created_dids: [],
            };
            try {
                if ((0, inputSecurity_1.hasHtmlMarkup)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.name)) {
                    responseObj.success = false;
                    responseObj.message = "DID name cannot contain HTML markup.";
                    return responseObj;
                }
                //Logger.info("DidwwControllerOwn", `addDidNumber: Starting to process ${datas} DID numbers for user ${userData?.uuid}`);
                for (const data of datas) {
                    const rawDidNumber = (data === null || data === void 0 ? void 0 : data.provider) != "didw" ? data === null || data === void 0 ? void 0 : data.didNumber : data === null || data === void 0 ? void 0 : data.did_number;
                    const normalizedDidNumber = CommonHelper.normalizePurchasedDidNumber(rawDidNumber !== null && rawDidNumber !== void 0 ? rawDidNumber : data === null || data === void 0 ? void 0 : data.did_number) ||
                        CommonHelper.addPlusIfNotExist(String((_a = rawDidNumber !== null && rawDidNumber !== void 0 ? rawDidNumber : data === null || data === void 0 ? void 0 : data.did_number) !== null && _a !== void 0 ? _a : ""));
                    const didUniqueId = data === null || data === void 0 ? void 0 : data.id;
                    const orderId = data === null || data === void 0 ? void 0 : data.order_id; //temporary
                    const country = data === null || data === void 0 ? void 0 : data.country; //temporary
                    const countryISOCode = data === null || data === void 0 ? void 0 : data.countryISOCode; //temporary
                    const state = data === null || data === void 0 ? void 0 : data.state; //temporary
                    ///Logger.info("DidwwControllerOwn", `addDidNumber: Processing DID Number ${rawDidNumber} with Order ID ${orderId}`);
                    responseObj.did_number = normalizedDidNumber;
                    // Create DIDNumber
                    const didNumber = {
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        created_by: userData === null || userData === void 0 ? void 0 : userData.uuid,
                        //did_number: formatToE164(rawDidNumber, requestedData?.country_iso),
                        did_number: normalizedDidNumber,
                        did_country: country !== null && country !== void 0 ? country : requestedData === null || requestedData === void 0 ? void 0 : requestedData.country,
                        did_city: (_c = (_b = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_city) !== null && _b !== void 0 ? _b : requestedData === null || requestedData === void 0 ? void 0 : requestedData.city) !== null && _c !== void 0 ? _c : "",
                        did_state: state,
                        did_name: (_d = requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) !== null && _d !== void 0 ? _d : rawDidNumber,
                        site_uuid: (_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.site) !== null && _e !== void 0 ? _e : "",
                        buy_date: (0, utils_1.formatDate)(),
                        renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
                        monthly_cost: requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount,
                        setup_cost: 0.0,
                        did_type: (_f = (0, commonUtils_1.getDidTypeRequestData)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_type)) !== null && _f !== void 0 ? _f : "L",
                        type: "P",
                        // status: "N",
                        did_order_id: orderId,
                        package_uuid: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_uuid) || null,
                        features: requestedData === null || requestedData === void 0 ? void 0 : requestedData.features,
                    };
                    const createdDid = yield DIDNumber_1.default.create(didNumber);
                    responseObj.created_dids.push({
                        uuid: (_g = createdDid === null || createdDid === void 0 ? void 0 : createdDid.uuid) !== null && _g !== void 0 ? _g : null,
                        did_number: (_h = createdDid === null || createdDid === void 0 ? void 0 : createdDid.did_number) !== null && _h !== void 0 ? _h : null,
                        did_order_id: (_j = createdDid === null || createdDid === void 0 ? void 0 : createdDid.did_order_id) !== null && _j !== void 0 ? _j : null,
                    });
                    // AG1.2 (row B2) 2026-09-07 — NATIVE trunk binding.
                    // Previously this resolved the DID through the WHOLESALE service
                    // (did/order/status) and then bound the trunk with
                    // addTrunkWholesale -> DIDWW_VOICE_TRUNK_WHOLESALE. On this path
                    // that was wrong twice over:
                    //   1. the order is placed NATIVELY by createOrderInternal
                    //      (POST {DID_WW_URL}orders), so the wholesale service has no
                    //      record of this order id and the lookup could never resolve;
                    //   2. the trunk a purchase must land on is the native
                    //      voice_in_trunk ("unified"), not the wholesale trunk.
                    // It also never persisted did_id, which is why a row could exist
                    // with an order id and no carrier id and so could never be
                    // reconciled against the carrier (see AG1.2-e).
                    // Resolve the DID natively from the order, persist its carrier id,
                    // then bind the native trunk.
                    const nativeOrderId = orderId || didUniqueId || null;
                    let resolvedDidId = null;
                    let resolvedDidNumber = null;
                    if (nativeOrderId) {
                        try {
                            const nativeLookup = yield (0, didHelper_1.callDidwwGetRequest)(`?filter[order.id]=${nativeOrderId}`);
                            const firstDid = ((nativeLookup === null || nativeLookup === void 0 ? void 0 : nativeLookup.data) || [])[0];
                            resolvedDidId = (firstDid === null || firstDid === void 0 ? void 0 : firstDid.id) || null;
                            resolvedDidNumber = (firstDid === null || firstDid === void 0 ? void 0 : firstDid.attributes)
                                ? firstDid.attributes.number
                                : null;
                        }
                        catch (lookupError) {
                            console.error("[addDidNumber] native DID lookup failed for order", nativeOrderId, lookupError === null || lookupError === void 0 ? void 0 : lookupError.message);
                        }
                    }
                    if (resolvedDidId) {
                        const rowPatch = { did_id: resolvedDidId };
                        // The order document does not carry the number; if the row was
                        // created without one, take the carrier's own value.
                        if (!normalizedDidNumber && resolvedDidNumber) {
                            rowPatch.did_number = CommonHelper.addPlusIfNotExist(String(resolvedDidNumber));
                        }
                        yield DIDNumber_1.default.update(rowPatch, { where: { uuid: createdDid === null || createdDid === void 0 ? void 0 : createdDid.uuid } });
                        yield (0, didHelper_1.addTrunk)(resolvedDidId);
                    }
                    else {
                        console.error("[addDidNumber] could not resolve a carrier DID for order", nativeOrderId, "- trunk NOT bound, row left without did_id");
                    }
                    // successCount++;
                    logger_1.Logger.info("DidwwControllerOwn", `addDidNumber: Successfully bought DID Number ${rawDidNumber} with Order ID ${orderId}`);
                }
                responseObj.success = true;
                responseObj.message = "DID Number bought successfully!";
                return responseObj;
            }
            catch (error) {
                //Logger.error("DidwwControllerOwn", `addDidNumber: Error occurred - ${error?.message}`);
                responseObj.success = false;
                responseObj.message = error === null || error === void 0 ? void 0 : error.message;
                return responseObj;
            }
        });
    }
    static addCallBackDidNumber(data, requestedData, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            let responseObj = {};
            try {
                if ((0, inputSecurity_1.hasHtmlMarkup)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.name)) {
                    responseObj.success = false;
                    responseObj.message = "DID name cannot contain HTML markup.";
                    return responseObj;
                }
                const rawDidNumber = data.did_number;
                const normalizedDidNumber = CommonHelper.normalizePurchasedDidNumber(rawDidNumber) ||
                    CommonHelper.addPlusIfNotExist(String(rawDidNumber !== null && rawDidNumber !== void 0 ? rawDidNumber : ""));
                // Create DIDNumber
                const didNumber = {
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    created_by: userData === null || userData === void 0 ? void 0 : userData.uuid,
                    user_uuid: userData === null || userData === void 0 ? void 0 : userData.uuid,
                    did_number: normalizedDidNumber,
                    did_country: requestedData === null || requestedData === void 0 ? void 0 : requestedData.country,
                    did_city: (_b = (_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_city) !== null && _a !== void 0 ? _a : requestedData === null || requestedData === void 0 ? void 0 : requestedData.city) !== null && _b !== void 0 ? _b : "",
                    did_state: (_d = (_c = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_state) !== null && _c !== void 0 ? _c : requestedData === null || requestedData === void 0 ? void 0 : requestedData.state) !== null && _d !== void 0 ? _d : "",
                    did_name: (_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) !== null && _e !== void 0 ? _e : rawDidNumber,
                    site_uuid: (_f = requestedData === null || requestedData === void 0 ? void 0 : requestedData.site) !== null && _f !== void 0 ? _f : "",
                    buy_date: (0, utils_1.formatDate)(),
                    renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
                    monthly_cost: 0.0,
                    setup_cost: 0.0,
                    did_type: (_g = (0, commonUtils_1.getDidTypeRequestData)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_type)) !== null && _g !== void 0 ? _g : "L",
                    type: "P",
                    // status: "N",
                };
                yield DIDNumber_1.default.create(didNumber);
                // successCount++;
                responseObj.success = true;
                responseObj.message = "DID Number bought successfully!";
                return responseObj;
            }
            catch (error) {
                console.error("ERROR===========>", error);
                responseObj.success = false;
                responseObj.message = error === null || error === void 0 ? void 0 : error.message;
                return responseObj;
            }
        });
    }
    static saveCard(userData_1, paymentMethodId_1) {
        return __awaiter(this, arguments, void 0, function* (userData, paymentMethodId, save = true, setAsDefault = false) {
            var _a, _b, _c, _d, _e, _f;
            let responseObj = {
                success: false,
                message: "Something went wrong",
                customerId: null,
            };
            let customerIsNew = false;
            let customerId;
            const stripeDetails = yield CommonHelper.getStripeDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid);
            const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
            if (!paymentMethodId) {
                responseObj.success = false;
                responseObj.message = "Please provide payment method ID";
                return responseObj;
            }
            // Get the payment method details
            let cardDetail = yield stripe.paymentMethods.retrieve(paymentMethodId);
            const paymentCustomerToken = yield Company_1.default.findOne({
                where: {
                    uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                },
            });
            if (!(paymentCustomerToken === null || paymentCustomerToken === void 0 ? void 0 : paymentCustomerToken.stripe_token)) {
                customerIsNew = true;
                // Create customer without source
                const customer = yield stripe.customers.create({
                    description: "Create customer for mcm",
                    email: userData === null || userData === void 0 ? void 0 : userData.email,
                    name: `${userData === null || userData === void 0 ? void 0 : userData.first_name} ${userData === null || userData === void 0 ? void 0 : userData.last_name}`,
                });
                customerId = customer.id;
                // Save customer ID to company
                yield Company_1.default.update({
                    stripe_token: customerId,
                }, {
                    where: {
                        uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    },
                });
            }
            else {
                customerId = paymentCustomerToken.stripe_token;
            }
            const attachedCustomerId = String(typeof (cardDetail === null || cardDetail === void 0 ? void 0 : cardDetail.customer) === "string"
                ? cardDetail.customer
                : (_b = (_a = cardDetail === null || cardDetail === void 0 ? void 0 : cardDetail.customer) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : "").trim();
            if (attachedCustomerId) {
                if (attachedCustomerId !== String(customerId !== null && customerId !== void 0 ? customerId : "").trim()) {
                    responseObj.success = false;
                    responseObj.message = "This payment method is already attached to a different customer.";
                    return responseObj;
                }
            }
            else {
                yield stripe.paymentMethods.attach(paymentMethodId, {
                    customer: customerId,
                });
                cardDetail = yield stripe.paymentMethods.retrieve(paymentMethodId);
            }
            if (save === true) {
                // Encrypt card details
                const cardId = yield CommonHelper.encrypt(cardDetail.id);
                const expMonth = yield CommonHelper.encrypt((_c = cardDetail.card) === null || _c === void 0 ? void 0 : _c.exp_month);
                const expYear = yield CommonHelper.encrypt((_d = cardDetail.card) === null || _d === void 0 ? void 0 : _d.exp_year);
                let card = yield Card_1.default.findOne({
                    where: {
                        card_id: cardId,
                    },
                });
                if (!card) {
                    card = yield Card_1.default.create({
                        card_id: cardId,
                        user_uuid: userData.uuid,
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        last4: (_e = cardDetail.card) === null || _e === void 0 ? void 0 : _e.last4,
                        exp_month: expMonth,
                        exp_year: expYear,
                        brand: (_f = cardDetail.card) === null || _f === void 0 ? void 0 : _f.brand,
                        is_primary: customerIsNew ? 1 : 0,
                        payment_method_id: paymentMethodId,
                    });
                }
                if (customerIsNew === true || setAsDefault === true) {
                    // Set as default payment method for future off-session payments.
                    yield stripe.customers.update(customerId, {
                        invoice_settings: {
                            default_payment_method: paymentMethodId,
                        },
                    });
                    yield Card_1.default.update({
                        is_primary: 0,
                    }, {
                        where: {
                            company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        },
                    });
                    yield Card_1.default.update({
                        is_primary: 1,
                    }, {
                        where: {
                            card_id: cardId,
                            company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        },
                    });
                }
            }
            responseObj.customer_id = customerId !== null && customerId !== void 0 ? customerId : null;
            responseObj.success = true;
            responseObj.message = "Card saved successfully.";
            return responseObj;
        });
    }
    static advanceNumberFilter(num) {
        return __awaiter(this, void 0, void 0, function* () {
            let formattedNum = num.replace("+", "");
            const userPrefix = "";
            if (userPrefix !== "") {
                if (formattedNum.charAt(0) === "0") {
                    formattedNum = userPrefix + formattedNum;
                }
                else if (formattedNum.length <= 10) {
                    formattedNum = userPrefix + formattedNum;
                }
            }
            const number = [];
            for (let i = formattedNum.length; i > 0; i--) {
                number.push(formattedNum.substring(0, i));
            }
            return number;
        });
    }
    static getDisabledModulesFromUpcoming(currentPlan, upcoming) {
        const result = {};
        const upcomingModules = (upcoming === null || upcoming === void 0 ? void 0 : upcoming.plan_features) || {};
        const hasISShowFalse = (obj) => {
            if (!obj || typeof obj !== "object")
                return false;
            if (obj.IS_SHOW === false)
                return true;
            for (const key in obj) {
                if (typeof obj[key] === "object" && hasISShowFalse(obj[key])) {
                    return true;
                }
            }
            return false;
        };
        for (const moduleKey in upcomingModules) {
            const upcomingModule = upcomingModules[moduleKey];
            if (hasISShowFalse(upcomingModule)) {
                result[moduleKey] = false;
            }
        }
        return result;
    }
    static setIsShow(obj, value) {
        if (obj && typeof obj === "object") {
            for (const key in obj) {
                if (key === "IS_SHOW") {
                    obj[key] = value;
                }
                else if (typeof obj[key] === "object") {
                    this.setIsShow(obj[key], value);
                }
            }
        }
    }
    static profileAndRoleUpdates(req, user_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const requestUser = req.auth;
                const requestBody = req === null || req === void 0 ? void 0 : req.body;
                const userDetail = yield User_1.default.findOne({
                    where: {
                        uuid: user_uuid,
                    },
                    attributes: ["first_name", "last_name", "email", "extension", "role_uuid"],
                    include: [
                        {
                            model: Role_1.default,
                            as: "role_data",
                            required: false,
                            attributes: ["name"],
                        },
                        {
                            model: CustomRole_1.default,
                            as: "custom_role_data",
                            required: false,
                            attributes: ["name"],
                        },
                    ],
                    raw: true,
                });
                if (!userDetail) {
                    return false;
                }
                const role_name = (userDetail === null || userDetail === void 0 ? void 0 : userDetail["custom_role_data.name"]) || (userDetail === null || userDetail === void 0 ? void 0 : userDetail["role_data.name"]) || null;
                const fullName = `${userDetail.first_name || ""} ${userDetail.last_name || ""}`.trim();
                const tenantProfilePayload = {
                    user_uuid,
                    first_name: userDetail.first_name,
                    last_name: userDetail.last_name,
                    role: role_name,
                };
                void TenantApiService_1.TenantApiService.callTenantApi(requestUser === null || requestUser === void 0 ? void 0 : requestUser.db_name, "department/profile-update-call", "POST", tenantProfilePayload, req === null || req === void 0 ? void 0 : req.auth).catch((error) => {
                    console.error("TenantApiService error occurred while updating profile:", (error === null || error === void 0 ? void 0 : error.message) || error);
                });
                const profileSyncPayload = {
                    domain: requestUser === null || requestUser === void 0 ? void 0 : requestUser.domain,
                    userID: user_uuid,
                    name: fullName,
                    email: userDetail === null || userDetail === void 0 ? void 0 : userDetail.email,
                    extension: userDetail === null || userDetail === void 0 ? void 0 : userDetail.extension,
                };
                void Promise.allSettled([
                    SocketApiService_1.SocketApiService.callSocketApi("chat-update-user-data", "POST", profileSyncPayload),
                    (() => __awaiter(this, void 0, void 0, function* () {
                        try {
                            yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/update-user-data", "POST", profileSyncPayload, req === null || req === void 0 ? void 0 : req.auth);
                        }
                        catch (error) {
                            console.error("CalendarApiService error occurred while updating profile:", (error === null || error === void 0 ? void 0 : error.message) || error);
                        }
                        return VideoApiService_1.VideoApiService.callVideoApi("meeting/update-user-data", "POST", profileSyncPayload, req === null || req === void 0 ? void 0 : req.auth);
                    }))(),
                ]).then((serviceSyncResults) => {
                    const serviceNames = ["SocketApiService", "VideoApiService"];
                    serviceSyncResults.forEach((result, index) => {
                        var _a;
                        if (result.status === "rejected") {
                            console.error(`${serviceNames[index]} error occurred while updating profile:`, ((_a = result.reason) === null || _a === void 0 ? void 0 : _a.message) || result.reason);
                        }
                    });
                });
                if (((_b = (_a = requestBody === null || requestBody === void 0 ? void 0 : requestBody.settings) === null || _a === void 0 ? void 0 : _a.role) === null || _b === void 0 ? void 0 : _b.label) || ((requestBody === null || requestBody === void 0 ? void 0 : requestBody.role_uuid) && Array.isArray(requestBody === null || requestBody === void 0 ? void 0 : requestBody.users))) {
                    try {
                        const payload = {
                            socketId: [user_uuid],
                            emitter: "role-update",
                            data: {
                                user_uuid: user_uuid,
                                role: role_name,
                                message: `${fullName} your role has been updated to ${role_name}`,
                            },
                        };
                        yield SocketApiService_1.SocketApiService.callSocketApi("user/role-update", "POST", payload);
                    }
                    catch (error) {
                        console.error(`SocketApiService error occurred while updating role: ${error.message}`);
                    }
                }
                // const queueDetail: any = await Queue.findAll({
                //     where: literal(
                //         `JSON_CONTAINS(members, '{"user_uuid": "${user_uuid}"}')`,
                //     ),
                //     attributes: ["uuid", "members", "manager"],
                // });
                // for (const queue of queueDetail) {
                //     // ---------- Update Manager ----------
                //     const managerObj: any = await this.safeParseJSON(queue.manager);
                //     if (managerObj?.user_uuid === user_uuid) {
                //         managerObj.label = fullName;
                //         managerObj.role = role_name;
                //         await Queue.update({
                //             manager: managerObj
                //         }, {
                //             where: {
                //                 uuid: queue.uuid
                //             }
                //         },);
                //     }
                //     // ---------- Update Members ----------
                //     let queueMembers: any[] = await this.safeParseJSON(queue.members);
                //     if (!Array.isArray(queueMembers)) continue;
                //     let updated = false;
                //     // Update matching user
                //     queueMembers = queueMembers.map((member) => {
                //         if (member?.user_uuid === user_uuid) {
                //             updated = true;
                //             return {
                //                 ...member,
                //                 label: fullName,
                //                 role: role_name,
                //             };
                //         }
                //         return member;
                //     });
                //     queueMembers = queueMembers.filter(
                //         (member, index, self) =>
                //             index === self.findIndex((m) => m.user_uuid === member.user_uuid),
                //     );
                //     if (updated) {
                //         await Queue.update({
                //             members: queueMembers
                //         }, {
                //             where: {
                //                 uuid: queue.uuid
                //             }
                //         },);
                //     }
                // }
                return true;
            }
            catch (error) {
                throw new Error(error === null || error === void 0 ? void 0 : error.message);
            }
        });
    }
    static cleanupDeletedUserReferences(user_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (user_uuid, transaction = null) {
            try {
                const normalizedUserUuid = Array.isArray(user_uuid)
                    ? user_uuid[0]
                    : user_uuid;
                if (!normalizedUserUuid)
                    return false;
                const txOptions = transaction
                    ? {
                        transaction,
                    }
                    : {};
                const agents = yield QueueAgentModel_1.default.find({
                    $or: [
                        {
                            "user_detail.user_uuid": normalizedUserUuid,
                        },
                        {
                            user_detail: {
                                $type: "string",
                                $regex: normalizedUserUuid,
                            },
                        },
                    ],
                })
                    .select("_id")
                    .lean();
                for (const agent of agents) {
                    if (!(agent === null || agent === void 0 ? void 0 : agent._id))
                        continue;
                    yield QueueAgentModel_1.default.updateOne({
                        _id: agent._id,
                    }, {
                        $set: {
                            user_detail: null,
                            status: "Logged Out",
                            state: "Idle",
                        },
                    });
                }
                const queues = yield QueueModel_1.default.find({
                    $or: [
                        { "members.user_uuid": normalizedUserUuid },
                        { "manager.user_uuid": normalizedUserUuid },
                        {
                            members: {
                                $type: "string",
                                $regex: normalizedUserUuid,
                            },
                        },
                        {
                            manager: {
                                $type: "string",
                                $regex: normalizedUserUuid,
                            },
                        },
                    ],
                })
                    .select("_id members manager")
                    .lean();
                for (const queue of queues) {
                    const updatePayload = {};
                    const managerObj = yield this.safeParseJSON(queue === null || queue === void 0 ? void 0 : queue.manager);
                    if ((managerObj === null || managerObj === void 0 ? void 0 : managerObj.user_uuid) === normalizedUserUuid) {
                        updatePayload.manager = null;
                    }
                    let members = yield this.safeParseJSON(queue === null || queue === void 0 ? void 0 : queue.members);
                    if (!Array.isArray(members))
                        members = [];
                    const filteredMembers = members.filter((member) => (member === null || member === void 0 ? void 0 : member.user_uuid) !== normalizedUserUuid);
                    if (filteredMembers.length !== members.length) {
                        updatePayload.members = filteredMembers;
                    }
                    if (Object.keys(updatePayload).length) {
                        yield QueueModel_1.default.updateOne({
                            _id: queue._id,
                        }, {
                            $set: updatePayload,
                        });
                    }
                }
                return true;
            }
            catch (error) {
                throw new Error(error === null || error === void 0 ? void 0 : error.message);
            }
        });
    }
    static getClientIp(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const cloudflareConnectingIp = (_a = req === null || req === void 0 ? void 0 : req.headers) === null || _a === void 0 ? void 0 : _a["cf-connecting-ip"];
            const xForwardedFor = (_b = req === null || req === void 0 ? void 0 : req.headers) === null || _b === void 0 ? void 0 : _b["x-forwarded-for"];
            let ip = "";
            if (typeof cloudflareConnectingIp === "string") {
                ip = cloudflareConnectingIp;
            }
            else if (Array.isArray(cloudflareConnectingIp)) {
                ip = cloudflareConnectingIp[0];
            }
            else if (typeof xForwardedFor === "string") {
                ip = xForwardedFor.split(",")[0];
            }
            else if (Array.isArray(xForwardedFor)) {
                ip = xForwardedFor[0];
            }
            else {
                ip = (_d = (_c = req === null || req === void 0 ? void 0 : req.socket) === null || _c === void 0 ? void 0 : _c.remoteAddress) !== null && _d !== void 0 ? _d : "";
            }
            /* Remove IPv6 prefix if present */
            ip = ip.trim().replace(/^::ffff:/, "");
            if (ip === "::1") {
                ip = "127.0.0.1";
            }
            return ip;
        });
    }
    static getClientIpGeolocation(req, clientIp) {
        return __awaiter(this, void 0, void 0, function* () {
            const resolvedClientIp = String(clientIp !== null && clientIp !== void 0 ? clientIp : yield this.getClientIp(req)).trim();
            if (!resolvedClientIp) {
                return null;
            }
            const getHeader = (name) => {
                var _a;
                const value = (_a = req === null || req === void 0 ? void 0 : req.headers) === null || _a === void 0 ? void 0 : _a[name];
                return String(Array.isArray(value) ? value[0] : value !== null && value !== void 0 ? value : "").trim();
            };
            const countryCode = getHeader("cf-ipcountry").toUpperCase();
            if (countryCode === "T1") {
                return "Tor network";
            }
            if (/^[A-Z]{2}$/.test(countryCode) && countryCode !== "XX") {
                try {
                    const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
                    return displayNames.of(countryCode) || countryCode;
                }
                catch (_error) {
                    return countryCode;
                }
            }
            let ipGeolocation = null;
            try {
                const geoip = require("geoip-lite");
                ipGeolocation = geoip.lookup(resolvedClientIp);
            }
            catch (_error) {
                ipGeolocation = null;
            }
            const lookupCountryCode = String((ipGeolocation === null || ipGeolocation === void 0 ? void 0 : ipGeolocation.country) || "").trim().toUpperCase();
            if (/^[A-Z]{2}$/.test(lookupCountryCode) && lookupCountryCode !== "XX") {
                try {
                    const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
                    return displayNames.of(lookupCountryCode) || lookupCountryCode;
                }
                catch (_error) {
                    return lookupCountryCode;
                }
            }
            return null;
        });
    }
    static saveMeetingDetail(requestedData, req) {
        return __awaiter(this, void 0, void 0, function* () {
            let returnResponse;
            try {
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/save", "POST", requestedData, req);
                returnResponse = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data;
                // let videoPayloadResponse = videoApiResponse?.data?.data?.result ?? null;
                // const CrmApiResponse = await CRMApiService.callCRMApi(
                //     "get-all-tokens",
                //     "POST",
                //     {},
                //     req,
                // );
                // let CrmApiResponseData = Array.isArray(CrmApiResponse?.data?.data?.result)
                //     ? CrmApiResponse?.data?.data?.result
                //     : [];
                // const tokenMap = CrmApiResponseData.reduce((acc: any, item: any) => {
                //     acc[item.type] = item.accessToken;
                //     return acc;
                // }, {});
                // if (videoPayloadResponse) {
                //     let calendarEventPayload = {
                //         // hubspotAccessToken: (tokenMap?.HUBSPOT) ? tokenMap?.HUBSPOT : null,
                //         // zohoAccessToken: (tokenMap?.ZOHO) ? tokenMap?.ZOHO : null,
                //         // pipedriveAccessToken: (tokenMap?.pipedriveAccessToken) ? tokenMap?.ZOHO : null,
                //         googleAccessToken: videoPayloadResponse?.googleAccessToken,
                //         googleCalendarId: videoPayloadResponse?.googleCalendarId,
                //         outlookCalendarId: videoPayloadResponse?.outlookCalendarId,
                //         googleEventId: videoPayloadResponse?.googleEventId,
                //         outlookEventId: videoPayloadResponse?.outlookEventId,
                //         name: videoPayloadResponse?.name,
                //         startTime: videoPayloadResponse?.startUtc,
                //         endTime: videoPayloadResponse?.endUtc,
                //         timezone: videoPayloadResponse?.timezone,
                //         hostName: videoPayloadResponse?.hostName,
                //         members: requestedData?.members,
                //         origin: requestedData?.origin,
                //     };
                //     let calendarEventUrl = requestedData?.meetingId
                //         ? "calendar/event/update"
                //         : "calendar/event/create";
                //     let calendarApiResponse: any;
                //     try {
                //         calendarApiResponse = await CalendarApiService.callCalendarApi(
                //             calendarEventUrl,
                //             "POST",
                //             calendarEventPayload,
                //             req,
                //         );
                //     } catch (calendarError: any) {
                //         const calendarErrorMessage = String(
                //             calendarError?.message ?? "",
                //         ).toLowerCase();
                //         const isInvalidGrantError =
                //             calendarErrorMessage.includes("invalid_grant") ||
                //             calendarErrorMessage.includes("invalid grant");
                //         // Token revocation/expiry should not block meeting save.
                //         if (isInvalidGrantError) {
                //             console.warn(
                //                 `saveMeetingDetail: skipping calendar sync due to OAuth grant error for company ${req?.company_uuid ?? "N/A"} - ${calendarError?.message}`,
                //             );
                //             return returnResponse;
                //         }
                //         throw calendarError;
                //     }
                //     let calendarPayloadResponse =
                //         calendarApiResponse?.data?.data?.result ?? null;
                //     if (calendarPayloadResponse) {
                //         requestedData.meetingId = requestedData?.meetingId
                //             ? requestedData?.meetingId
                //             : videoPayloadResponse?.meetingId;
                //         requestedData.googleCalendarId =
                //             calendarPayloadResponse?.googleCalendarId ??
                //             calendarEventPayload?.googleCalendarId;
                //         requestedData.googleEventId = calendarPayloadResponse?.googleEventId;
                //         requestedData.outlookCalendarId =
                //             calendarPayloadResponse?.outlookCalendarId ??
                //             calendarEventPayload?.outlookCalendarId;
                //         requestedData.outlookEventId =
                //             calendarPayloadResponse?.outlookEventId;
                //         requestedData.hubspotEventId =
                //             calendarPayloadResponse?.hubspotEventId;
                //         requestedData.zohoEventId = String(
                //             calendarPayloadResponse?.zohoEventId,
                //         );
                //         await VideoApiService.callVideoApi(
                //             "meeting/save",
                //             "POST",
                //             requestedData,
                //             req,
                //         );
                //     }
                // }
                return returnResponse;
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    static safeParseJSON(data, fallback = {}) {
        if (typeof data === "string") {
            try {
                return JSON.parse(data);
            }
            catch (err) {
                console.error("Invalid JSON string:", err);
                return fallback;
            }
        }
        return data;
    }
    static costCalculator(uuid_2, lines_1) {
        return __awaiter(this, arguments, void 0, function* (uuid, lines, plan_duration = 1) {
            const plan = yield Plan_1.default.findOne({
                where: {
                    uuid,
                },
            });
            if (plan) {
                const plan_label = getPlanLabel(Number(plan_duration));
                let costAmount;
                for (let cost of plan === null || plan === void 0 ? void 0 : plan.cost) {
                    if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                        costAmount = yield CommonHelper.getPlanCost(cost);
                    }
                }
                return costAmount;
            }
            throw new ThrowException_1.default(`Error in creating user (DB).`, "FileNotFoundError");
        });
    }
    static planPricing(uuid_2, lines_1) {
        return __awaiter(this, arguments, void 0, function* (uuid, lines, plan_duration = 1, actionType = "") {
            const plan = yield Plan_1.default.findOne({
                where: {
                    uuid,
                },
            });
            if (plan) {
                const plan_label = getPlanLabel(Number(plan_duration));
                let planPricing;
                for (let cost of plan === null || plan === void 0 ? void 0 : plan.cost) {
                    if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                        planPricing = {
                            plan_uuid: plan === null || plan === void 0 ? void 0 : plan.uuid,
                            plan_name: plan === null || plan === void 0 ? void 0 : plan.plan_name,
                            type: cost === null || cost === void 0 ? void 0 : cost.type,
                            discount: cost === null || cost === void 0 ? void 0 : cost.discount,
                            discount_price: cost === null || cost === void 0 ? void 0 : cost.discount_price,
                            original_price: cost === null || cost === void 0 ? void 0 : cost.original_price,
                            discount_enabled: (cost === null || cost === void 0 ? void 0 : cost.discount_enabled) === true &&
                                (actionType === "SIGNUP" ||
                                    actionType === "PLAN_UPGRADE" ||
                                    actionType === "TRIAL_PLAN_UPGRADE")
                                ? cost === null || cost === void 0 ? void 0 : cost.discount_enabled
                                : false,
                        };
                    }
                }
                return planPricing;
            }
            throw new ThrowException_1.default(`Error in creating user (DB).`, "FileNotFoundError");
        });
    }
    static releaseDidForwarding(db_name, did_number) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const transaction = yield database_1.sequelize.transaction();
            try {
                const ivrs = [];
                const model = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number,
                    },
                    transaction,
                });
                if (!model) {
                    throw new Error("DID number not found");
                }
                /* --------- Parse forwarding & collect IVRs --------- */
                if (model.forward_call_actions && (0, utils_1.isValidJson)(model.forward_call_actions)) {
                    const { call_handling } = JSON.parse(model.forward_call_actions);
                    if (((_a = call_handling === null || call_handling === void 0 ? void 0 : call_handling.business_hours) === null || _a === void 0 ? void 0 : _a.type) === "IVR" && call_handling.business_hours.value) {
                        ivrs.push(call_handling.business_hours.value);
                    }
                    if (((_b = call_handling === null || call_handling === void 0 ? void 0 : call_handling.closed_hours) === null || _b === void 0 ? void 0 : _b.type) === "IVR" && call_handling.closed_hours.value) {
                        ivrs.push(call_handling.closed_hours.value);
                    }
                }
                /* --------- Soft delete DID & clear forwarding --------- */
                model.forward_call_actions = null;
                model.site_uuid = null;
                model.user_uuid = null;
                model.deleted_at = new Date();
                yield model.save({
                    transaction,
                });
                /* --------- Release IVRs --------- */
                if (ivrs.length) {
                    yield database_1.sequelize.query(`UPDATE ${db_name}.ivrs SET did_number = NULL WHERE extension IN (:ivrs)`, {
                        replacements: {
                            ivrs,
                        },
                        transaction,
                    });
                }
                /* --------- Update User --------- */
                const user = yield User_1.default.findOne({
                    where: {
                        uuid: model.user_uuid,
                    },
                    transaction,
                });
                if (user) {
                    const callForwarding = (_c = user.call_forwarding) !== null && _c !== void 0 ? _c : {};
                    callForwarding.outgoing_calls = Object.assign(Object.assign({}, ((_d = callForwarding.outgoing_calls) !== null && _d !== void 0 ? _d : {})), { default_caller_id: "" });
                    yield User_1.default.update({
                        caller_id: null,
                        call_forwarding: callForwarding,
                    }, {
                        where: {
                            uuid: user.uuid,
                        },
                        transaction
                    });
                }
                yield transaction.commit();
                return true;
            }
            catch (error) {
                yield transaction.rollback();
                console.error("releaseDidForwarding error:", error);
                throw error;
            }
        });
    }
    static generateRandomExtension(company_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (company_uuid, campaignId = null) {
            if (campaignId) {
                const existing = yield QueueModel_1.default.findOne({
                    where: {
                        company_uuid,
                        campaign_uuid: campaignId,
                    },
                });
                if (existing) {
                    return existing.extension;
                }
            }
            const min = 1000;
            const max = 9999;
            const allExtensions = Array.from({
                length: max - min + 1,
            }, (_, i) => (min + i).toString());
            this.shuffle(allExtensions);
            for (let extension of allExtensions) {
                const existsAnywhere = yield QueueModel_1.default.findOne({
                    where: {
                        company_uuid,
                        extension,
                    },
                });
                if (!existsAnywhere) {
                    return extension;
                }
            }
            throw new Error("No available extension numbers.");
        });
    }
    static calculateRemainingAndPlanDays(plan_expiration_date, plan_duration) {
        return __awaiter(this, void 0, void 0, function* () {
            const start = (0, moment_timezone_1.default)().startOf("day");
            const end = (0, moment_timezone_1.default)(plan_expiration_date, "YYYY-MM-DD").startOf("day");
            if (end.isSameOrBefore(start)) {
                return {
                    remainingDays: 0,
                    planDays: plan_duration * 30,
                };
            }
            // Full calendar months difference
            const fullMonths = end.diff(start, "months");
            // Move start forward by full months
            const monthAdjustedStart = start.clone().add(fullMonths, "months");
            // Remaining days after full months
            const remainingCalendarDays = end.diff(monthAdjustedStart, "days");
            // Business rule: every month = 30 days
            // const remainingDaysTest = ((fullMonths * 30) + remainingCalendarDays) > 0 ? (fullMonths * 30) + remainingCalendarDays : 29;
            // const remainingDays = (fullMonths * 30) + remainingCalendarDays;
            const remainingDays = fullMonths * 30 + remainingCalendarDays > 0
                ? fullMonths * 30 + remainingCalendarDays
                : 1;
            const planDays = plan_duration * 30;
            return {
                remainingDays,
                planDays,
            };
        });
    }
    static getCalculatedTaxDetail(tax_calculation_id_1, actual_cost_1, licenses_1) {
        return __awaiter(this, arguments, void 0, function* (tax_calculation_id, actual_cost, licenses, company_uuid = null, ignore_error = false, website_uuid = null) {
            var _a, _b;
            try {
                const stripeDetails = yield CommonHelper.getStripeDetails(company_uuid, website_uuid);
                const stripeSecretKey = String((_a = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _a !== void 0 ? _a : "").trim();
                if (!stripeSecretKey) {
                    throw new Error("Stripe secret key not configured for provided company_uuid/website_uuid.");
                }
                const stripe = new stripe_1.default(stripeSecretKey);
                const toMoney = (value) => Number(value.toFixed(2));
                if (!tax_calculation_id)
                    return {};
                const taxCalculation = yield stripe.tax.calculations.retrieve(tax_calculation_id);
                const tax_address = (_b = taxCalculation.customer_details) === null || _b === void 0 ? void 0 : _b.address;
                let total_cost_without_tax = Number(actual_cost * licenses);
                let total_cost = Number((total_cost_without_tax +
                    taxCalculation.tax_amount_exclusive / 100).toFixed(2));
                let tax_per_license = Number((taxCalculation.tax_amount_exclusive / 100 / licenses).toFixed(2));
                const taxResponse = {
                    plan_cost: toMoney(actual_cost),
                    sub_total: toMoney((taxCalculation.amount_total - taxCalculation.tax_amount_exclusive) /
                        100),
                    tax_amount: toMoney(taxCalculation.tax_amount_exclusive / 100),
                    total_amount: toMoney(taxCalculation.amount_total / 100),
                    licenses: licenses,
                    tax_percentage: toMoney((taxCalculation.tax_amount_exclusive /
                        (taxCalculation.amount_total -
                            taxCalculation.tax_amount_exclusive)) *
                        100),
                    tax_per_license: toMoney(tax_per_license),
                    currency: taxCalculation.currency,
                    tax_calculation_id: taxCalculation.id,
                    tax_location: {
                        country: (tax_address === null || tax_address === void 0 ? void 0 : tax_address.country) || "",
                        state: (tax_address === null || tax_address === void 0 ? void 0 : tax_address.state) || "",
                        postal_code: (tax_address === null || tax_address === void 0 ? void 0 : tax_address.postal_code) || "",
                        city: (tax_address === null || tax_address === void 0 ? void 0 : tax_address.city) || "",
                        line1: (tax_address === null || tax_address === void 0 ? void 0 : tax_address.line1) || "",
                    },
                };
                if (total_cost !== taxResponse.total_amount && ignore_error === false) {
                    throw new Error("Amount does not match!");
                }
                return {
                    total_cost,
                    taxResponse,
                };
            }
            catch (error) {
                throw new Error(error === null || error === void 0 ? void 0 : error.message);
            }
        });
    }
    static calculatePlanTax(plan_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (plan_uuid, company_uuid = null, licenses, plan_duration, line1, country, city, state, postal_code, cost = null, type = null, website_uuid = null) {
            var _a, _b;
            try {
                const normalizedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
                const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim();
                let plan_cost_obj = null;
                let plan_cost = null;
                let full_plan_cost_before_proration = null;
                let getCompanyDetail = null;
                if (cost) {
                    plan_cost_obj = cost;
                } // Prioritizing coming cost obj from function call
                if (normalizedCompanyUuid) {
                    getCompanyDetail = yield Company_1.default.findOne({
                        where: {
                            uuid: normalizedCompanyUuid,
                        },
                    });
                    if (!getCompanyDetail) {
                        throw new Error("Company not found");
                    }
                    if (!plan_uuid)
                        plan_uuid = getCompanyDetail.plan_uuid;
                    plan_duration = Number(getCompanyDetail.plan_duration);
                    if (!Number.isFinite(plan_duration) || plan_duration <= 0) {
                        throw new Error("Invalid plan_duration");
                    }
                    line1 = getCompanyDetail.address;
                    country = getCompanyDetail.country;
                    city = getCompanyDetail.city;
                    state = getCompanyDetail.state;
                    postal_code = getCompanyDetail.postal_code;
                }
                if (type === null || type === undefined || type === "") {
                    // Handling PRORATED cost (No type function calling)
                    if (!normalizedCompanyUuid) {
                        throw new Error("company_uuid is required for prorated calculation");
                    }
                    if (!getCompanyDetail.purchase_plan_detail) {
                        throw new Error("Missing purchase_plan_detail");
                    }
                    plan_cost_obj =
                        typeof getCompanyDetail.purchase_plan_detail === "string"
                            ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                            : getCompanyDetail.purchase_plan_detail;
                    full_plan_cost_before_proration =
                        yield CommonHelper.getPlanCost(plan_cost_obj);
                    const { remainingDays, planDays } = yield CommonHelper.calculateRemainingAndPlanDays(getCompanyDetail.plan_expiration_date, plan_duration); // Calculating remaining days
                    plan_cost = yield CommonHelper.calculateDeductCost(full_plan_cost_before_proration, planDays, remainingDays); // calculating Prorated cost
                }
                else if (type) {
                    // PLAN_UPGRADE | TRIAL_PLAN_UPGRADE | SIGNUP | RENEWAL
                    const allowedTypes = [
                        "SIGNUP",
                        "PLAN_UPGRADE",
                        "TRIAL_PLAN_UPGRADE",
                        "RENEWAL",
                    ];
                    if (!allowedTypes.includes(type)) {
                        throw new Error(`Invalid plan type: ${type}`);
                    }
                    /* renewal-honours-snapshot: a renewal charges what the customer
                       bought at. `cost` is the locked object the caller supplies -
                       the line above already says it is "Prioritizing coming cost
                       obj from function call", and until now this branch discarded
                       it, so every renewal was repriced from the live plans row.
                       Only RENEWAL is spared: a SIGNUP must pay today's price and
                       an upgrade must be priced on the plan being moved to. With no
                       snapshot supplied the behaviour is unchanged. */
                    const lockedForRenewal = type === "RENEWAL" && plan_cost_obj ? plan_cost_obj : null;
                    plan_cost_obj = lockedForRenewal || (yield CommonHelper.planPricing(plan_uuid, licenses, plan_duration, type));
                    plan_cost = yield CommonHelper.getPlanCost(plan_cost_obj);
                }
                if (plan_cost === null || !Number.isFinite(plan_cost)) {
                    throw new Error("Invalid plan_cost calculated");
                }
                if (!Number.isInteger(licenses) || licenses <= 0) {
                    throw new Error("Invalid licenses count");
                }
                const total_cost = plan_cost * licenses;
                // Error handling
                if (!Number.isFinite(total_cost)) {
                    throw new Error("Invalid total_cost");
                }
                if (!plan_cost_obj) {
                    throw new Error("plan_cost_obj not resolved");
                }
                const stripeDetails = yield CommonHelper.getStripeDetails(normalizedCompanyUuid || null, normalizedWebsiteUuid || null);
                const stripeSecretKey = String((_a = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _a !== void 0 ? _a : "").trim();
                if (!stripeSecretKey) {
                    throw new Error("Stripe secret key not configured for provided company_uuid/website_uuid.");
                }
                const stripe = new stripe_1.default(stripeSecretKey);
                const taxCalculation = yield stripe.tax.calculations.create({
                    currency: "usd",
                    customer_details: {
                        address: {
                            line1,
                            city,
                            state,
                            postal_code,
                            country,
                        },
                        address_source: "billing",
                    },
                    line_items: [
                        {
                            amount: Math.round(total_cost * 100), // Stripe-safe
                            reference: "plan_purchase",
                        },
                    ],
                });
                return {
                    plan_cost: full_plan_cost_before_proration !== null && full_plan_cost_before_proration !== void 0 ? full_plan_cost_before_proration : plan_cost,
                    per_license_cost: Number((taxCalculation.amount_total - taxCalculation.tax_amount_exclusive) /
                        100 /
                        licenses).toFixed(2),
                    licenses,
                    sub_total: Number((taxCalculation.amount_total - taxCalculation.tax_amount_exclusive) /
                        100).toFixed(2),
                    tax_amount: Number(taxCalculation.tax_amount_exclusive / 100).toFixed(2),
                    tax_percentage: ((taxCalculation.tax_amount_exclusive /
                        (taxCalculation.amount_total -
                            taxCalculation.tax_amount_exclusive)) *
                        100).toFixed(2),
                    total_amount: Number(taxCalculation.amount_total / 100).toFixed(2),
                    currency: taxCalculation.currency,
                    tax_calculation_id: taxCalculation.id,
                    tax_location: {
                        country,
                        state,
                        postal_code,
                        city,
                        line1,
                    },
                    discount_applied: Boolean(plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_enabled),
                    discount_amount: (plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_enabled)
                        ? Math.max(0, plan_cost_obj.original_price * licenses - total_cost).toFixed(2)
                        : "0.00",
                    total_cost: Number(Number(total_cost || 0).toFixed(2)),
                };
            }
            catch (error) {
                const errorMessage = String((_b = error === null || error === void 0 ? void 0 : error.message) !== null && _b !== void 0 ? _b : "");
                console.error("CommonHelper.ts ~ calculatePlanTax ~ Tax error =====> ", errorMessage);
                const passthroughErrors = [
                    "Either company_uuid or website_uuid is required.",
                    "company_uuid is required for prorated calculation",
                    "Company not found",
                    "Invalid plan_duration",
                    "Missing purchase_plan_detail",
                    "Invalid plan_cost calculated",
                    "Invalid licenses count",
                    "Invalid total_cost",
                    "plan_cost_obj not resolved",
                    "Stripe secret key not configured for provided company_uuid/website_uuid.",
                ];
                /* Until 11 Sep 2026 this block was empty and every failure below -
                   a bad Stripe key, a broken plan row, a provider outage - was
                   reported as an address problem, which a corrected address can
                   never fix. Configuration errors are passed through as they are;
                   an address complaint from the tax provider keeps the address
                   wording; anything else says what it was. */
                if (passthroughErrors.includes(errorMessage) ||
                    errorMessage.startsWith("Invalid plan type:")) {
                    throw error;
                }
                if (/address|postal|zip|state|city|country|line1/i.test(errorMessage)) {
                    throw new Error("Invalid address details. Please check your state, city, and ZIP code.");
                }
                throw new Error(`We could not work out the tax for this order (${errorMessage || "tax provider error"}). Nothing was charged; please try again.`);
            }
        });
    }
    static getPlanCost(plan_cost_obj) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                plan_cost_obj =
                    (plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_enabled) === true
                        ? plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_price
                        : plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price;
                return plan_cost_obj;
            }
            catch (error) {
                throw new Error(error === null || error === void 0 ? void 0 : error.message);
            }
        });
    }
    static shuffle(array) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
    }
    static ucwords(str) {
        return str.replace(/\b\w/g, (char) => char.toUpperCase());
    }
    static generateUUID() {
        return __awaiter(this, void 0, void 0, function* () {
            const randomBytes = crypto.randomBytes(16);
            randomBytes[6] = (randomBytes[6] & 0x0f) | 0x40;
            randomBytes[8] = (randomBytes[8] & 0x3f) | 0x80;
            return randomBytes.toString("hex").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
        });
    }
    static buildSearch(search, fields) {
        return __awaiter(this, void 0, void 0, function* () {
            return {
                [sequelize_1.Op.or]: fields.map((field) => ({
                    [field]: {
                        [sequelize_1.Op.like]: `%${search}%`,
                    },
                })),
            };
        });
    }
    static sendAddFundNotification(userData, request, totalAmount, previousAmount) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { dateTime, timezone, year } = yield CommonHelper.getNotificationDateContext(userData);
            let notificationPayloadData = {
                type: "add_fund",
                email_notification: {
                    subject: `You've Successfully Added Funds to Your Wallet`,
                    body: "ADD_FUND_NOTIFICATION",
                    template: true,
                    data: {
                        name: `${userData.first_name} ${userData.last_name}`,
                        chargeAmount: request.charge_amount,
                        totalAmount: totalAmount,
                        previousAmount: previousAmount,
                        mode: (_a = request === null || request === void 0 ? void 0 : request.mode) !== null && _a !== void 0 ? _a : null,
                        reference_id: (_b = request === null || request === void 0 ? void 0 : request.reference_id) !== null && _b !== void 0 ? _b : null,
                        dateTime,
                        timezone,
                        year,
                    },
                },
                // socket_notification: {
                //   data: {
                //     name: `${userData.first_name} ${userData.last_name}`,
                //     current_date: moment().format("YYYY-MM-DD"),
                //   }
                // },
                sms_notification: null,
            };
            //await SmsController.sendNotification(notificationPayloadData, userData?.email, response);
            try {
                const { SmsController } = yield Promise.resolve().then(() => __importStar(require("../controllers/SmsController")));
                SmsController.sendNotification(notificationPayloadData, userData === null || userData === void 0 ? void 0 : userData.email, null, null, (_c = userData === null || userData === void 0 ? void 0 : userData.company_uuid) !== null && _c !== void 0 ? _c : null).catch((err) => {
                    console.error("Background notification failed #addFundV2:", err);
                });
            }
            catch (error) {
                console.error("🚀 ~ CommonHelper ~ sendAddFundNotification ~ error:", error);
            }
        });
    }
    static sendSecurityAlertNotification(alert_1, userUuid_1) {
        return __awaiter(this, arguments, void 0, function* (alert, userUuid, options = {}) {
            var _a, _b, _c, _d;
            const normalizedUserUuid = String(userUuid !== null && userUuid !== void 0 ? userUuid : "").trim();
            if (!normalizedUserUuid) {
                throw new Error("userUuid is required to send security alert notification.");
            }
            const user = yield User_1.default.findOne({
                attributes: [
                    "uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "company_uuid",
                    "extension",
                    "caller_id",
                ],
                where: {
                    uuid: normalizedUserUuid,
                },
            });
            if (!(user === null || user === void 0 ? void 0 : user.email)) {
                throw new Error(`User email not found for user_uuid ${normalizedUserUuid}.`);
            }
            const title = (alert === null || alert === void 0 ? void 0 : alert.title) || "Security alert";
            const description = options.description ||
                (alert === null || alert === void 0 ? void 0 : alert.summary) ||
                "We detected unusual activity and want you to review your account.";
            const actionPath = options.actionPath || "/notifications";
            const baseUrl = (user === null || user === void 0 ? void 0 : user.company_uuid)
                ? String((yield CommonHelper.getWebsiteUrl(user.company_uuid)) || "").replace(/\/$/, "")
                : "";
            const actionUrl = `${baseUrl}${actionPath}`;
            const userName = `${(_a = user === null || user === void 0 ? void 0 : user.first_name) !== null && _a !== void 0 ? _a : ""} ${(_b = user === null || user === void 0 ? void 0 : user.last_name) !== null && _b !== void 0 ? _b : ""}`.trim() || "there";
            let socketDomain = null;
            if (baseUrl) {
                try {
                    socketDomain = new URL(baseUrl).hostname;
                }
                catch (_e) {
                    socketDomain = baseUrl;
                }
            }
            const notificationPayloadData = {
                type: "security_alert",
                isSendEmail: (_c = options.isSendEmail) !== null && _c !== void 0 ? _c : true,
                email_notification: {
                    subject: title,
                    body: "SECURITY_ALERT_NOTIFICATION",
                    template: true,
                    data: {
                        subject: title,
                        body: description,
                        title,
                        description,
                        name: userName,
                        severity: (alert === null || alert === void 0 ? void 0 : alert.severity) || "SEV-3",
                        action_url: actionUrl,
                    },
                },
                socket_notification: {
                    data: {
                        domain: socketDomain,
                        extension: user === null || user === void 0 ? void 0 : user.extension,
                        type: "security_alert",
                        from: "INTERNAL",
                        didNumber: user === null || user === void 0 ? void 0 : user.caller_id,
                        severity: (alert === null || alert === void 0 ? void 0 : alert.severity) || "SEV-3",
                        title,
                        description,
                        time: new Date(),
                        actionPath,
                        alertUuid: (alert === null || alert === void 0 ? void 0 : alert.uuid) || null,
                        payload: alert,
                    },
                },
                sms_notification: null,
            };
            const { SmsController } = yield Promise.resolve().then(() => __importStar(require("../controllers/SmsController")));
            return SmsController.sendNotification(notificationPayloadData, user.email, null, null, (_d = user.company_uuid) !== null && _d !== void 0 ? _d : null);
        });
    }
    static getNotificationDateContext(userData) {
        return __awaiter(this, void 0, void 0, function* () {
            const timezone = yield CommonHelper.resolveNotificationTimezone(userData);
            const localizedNow = (0, moment_timezone_1.default)().tz(timezone);
            return {
                dateTime: localizedNow.format("YYYY-MM-DD hh:mm A"),
                timezone,
                year: localizedNow.year(),
            };
        });
    }
    static resolveNotificationTimezone(userData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const normalizedUserUuid = String((_a = userData === null || userData === void 0 ? void 0 : userData.uuid) !== null && _a !== void 0 ? _a : "").trim();
            if (normalizedUserUuid) {
                const user = yield User_1.default.findOne({
                    attributes: ["uuid", "site_uuid", "settings"],
                    include: [
                        {
                            model: Site_1.default,
                            as: "site_detail",
                            required: false,
                            attributes: ["uuid", "timezone"],
                        },
                    ],
                    where: {
                        uuid: normalizedUserUuid,
                    },
                });
                const siteTimezone = String((_c = (_b = user === null || user === void 0 ? void 0 : user.site_detail) === null || _b === void 0 ? void 0 : _b.timezone) !== null && _c !== void 0 ? _c : "").trim();
                if (siteTimezone && moment_timezone_1.default.tz.zone(siteTimezone)) {
                    return siteTimezone;
                }
                const settingsTimezone = CommonHelper.extractRegionalTimezoneFromSettings(user === null || user === void 0 ? void 0 : user.settings);
                if (settingsTimezone) {
                    return settingsTimezone;
                }
            }
            const normalizedSiteUuid = String((_d = userData === null || userData === void 0 ? void 0 : userData.site_uuid) !== null && _d !== void 0 ? _d : "").trim();
            if (normalizedSiteUuid) {
                const site = yield Site_1.default.findOne({
                    attributes: ["uuid", "timezone"],
                    where: {
                        uuid: normalizedSiteUuid,
                    },
                });
                const siteTimezone = String((_e = site === null || site === void 0 ? void 0 : site.timezone) !== null && _e !== void 0 ? _e : "").trim();
                if (siteTimezone && moment_timezone_1.default.tz.zone(siteTimezone)) {
                    return siteTimezone;
                }
            }
            const requestSettingsTimezone = CommonHelper.extractRegionalTimezoneFromSettings(userData === null || userData === void 0 ? void 0 : userData.settings);
            if (requestSettingsTimezone) {
                return requestSettingsTimezone;
            }
            return "UTC";
        });
    }
    static extractRegionalTimezoneFromSettings(settings) {
        var _a, _b, _c, _d;
        const timezoneValue = String((_d = (_c = (_b = (_a = settings === null || settings === void 0 ? void 0 : settings.operational_hours) === null || _a === void 0 ? void 0 : _a.regional) === null || _b === void 0 ? void 0 : _b.timezone) === null || _c === void 0 ? void 0 : _c.value) !== null && _d !== void 0 ? _d : "").trim();
        if (timezoneValue && moment_timezone_1.default.tz.zone(timezoneValue)) {
            return timezoneValue;
        }
        return null;
    }
    static createStripePaymentLink(_a) {
        return __awaiter(this, arguments, void 0, function* ({ amount, email, metaData }) {
            var _b, _c, _d, _e, _f, _g;
            const getWebsiteUrl = yield CommonHelper.getWebsiteUrl(metaData === null || metaData === void 0 ? void 0 : metaData.company_uuid);
            const stripeDetails = yield CommonHelper.getStripeDetails(metaData === null || metaData === void 0 ? void 0 : metaData.company_uuid);
            const normalizedAmount = Number(amount);
            if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
                throw new Error("Invalid plan amount. Please verify plan pricing configuration.");
            }
            const stripeSecretKey = String((_b = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _b !== void 0 ? _b : "").trim();
            if (!stripeSecretKey) {
                throw new Error("Stripe secret key not configured for provided company_uuid/website_uuid.");
            }
            const stripe = new stripe_1.default(stripeSecretKey);
            const company = yield Company_1.default.findOne({
                where: { uuid: metaData === null || metaData === void 0 ? void 0 : metaData.company_uuid },
                attributes: ["uuid", "stripe_token"],
            });
            let customerId = String((_c = company === null || company === void 0 ? void 0 : company.stripe_token) !== null && _c !== void 0 ? _c : "").trim();
            if (customerId) {
                try {
                    const existingCustomer = yield stripe.customers.retrieve(customerId);
                    if (existingCustomer === null || existingCustomer === void 0 ? void 0 : existingCustomer.deleted) {
                        customerId = "";
                    }
                }
                catch (_h) {
                    customerId = "";
                }
            }
            if (!customerId) {
                const customer = yield stripe.customers.create({
                    email,
                    metadata: {
                        company_uuid: String((_d = metaData === null || metaData === void 0 ? void 0 : metaData.company_uuid) !== null && _d !== void 0 ? _d : "").trim(),
                        user_uuid: String((_f = (_e = metaData === null || metaData === void 0 ? void 0 : metaData.user_id) !== null && _e !== void 0 ? _e : metaData === null || metaData === void 0 ? void 0 : metaData.user_uuid) !== null && _f !== void 0 ? _f : "").trim(),
                    },
                });
                customerId = String((_g = customer === null || customer === void 0 ? void 0 : customer.id) !== null && _g !== void 0 ? _g : "").trim();
                if (customerId && (company === null || company === void 0 ? void 0 : company.uuid)) {
                    yield Company_1.default.update({ stripe_token: customerId }, { where: { uuid: company.uuid } });
                }
            }
            const sessionPayload = {
                mode: "payment",
                payment_method_types: ["card"],
                line_items: [
                    {
                        price_data: {
                            currency: "USD",
                            product_data: {
                                name: "Company Subscription Activation",
                                description: "Complete your payment to activate your company account and start your subscription plan."
                            },
                            unit_amount: Math.round(normalizedAmount * 100),
                        },
                        quantity: 1,
                    },
                ],
                success_url: `${getWebsiteUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${getWebsiteUrl}/payment-cancel`,
                payment_intent_data: {
                    metadata: Object.assign({}, metaData),
                },
                saved_payment_method_options: {
                    payment_method_save: "enabled",
                },
                metadata: Object.assign({}, metaData),
            };
            if (customerId) {
                sessionPayload.customer = customerId;
            }
            else {
                sessionPayload.customer_email = email;
            }
            const session = yield stripe.checkout.sessions.create(sessionPayload);
            return session.url;
        });
    }
    static createStripePaymentLinkOld(_a) {
        return __awaiter(this, arguments, void 0, function* ({ amount, userId, companyUuid, email, }) {
            var _b;
            const getWebsiteUrl = yield CommonHelper.getWebsiteUrl(companyUuid);
            const stripeDetails = yield CommonHelper.getStripeDetails(companyUuid);
            const normalizedAmount = Number(amount);
            if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
                throw new Error("Invalid plan amount. Please verify plan pricing configuration.");
            }
            const stripeSecretKey = String((_b = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _b !== void 0 ? _b : "").trim();
            if (!stripeSecretKey) {
                throw new Error("Stripe secret key not configured for provided company_uuid/website_uuid.");
            }
            const stripe = new stripe_1.default(stripeSecretKey);
            const session = yield stripe.checkout.sessions.create({
                mode: "payment",
                payment_method_types: ["card"],
                customer_email: email,
                line_items: [
                    {
                        price_data: {
                            currency: "USD",
                            product_data: {
                                name: "Company Activation Fee",
                            },
                            unit_amount: Math.round(normalizedAmount * 100),
                        },
                        quantity: 1,
                    },
                ],
                success_url: `${getWebsiteUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${getWebsiteUrl}/payment-cancel`,
                metadata: {
                    user_id: userId,
                    purpose: "company_activation",
                },
            });
            return session.url;
        });
    }
    static getMonthlyProratedCost(monthlyCost) {
        return __awaiter(this, void 0, void 0, function* () {
            const currentDate = (0, moment_timezone_1.default)();
            const endOfMonth = currentDate.clone().endOf('month');
            const endOfMonthDate = endOfMonth.format('YYYY-MM-DD');
            const totalDaysInMonth = endOfMonth.date();
            const remainingDays = endOfMonth.diff(currentDate, 'days') + 1;
            const perDayCost = monthlyCost / totalDaysInMonth;
            let proratedCost = parseFloat((perDayCost * remainingDays).toFixed(2));
            if (proratedCost < 0.50) {
                proratedCost = 0.51;
            }
            const proratedCostInCents = Math.round(proratedCost * 100);
            return { monthlyCost, endOfMonthDate, totalDaysInMonth, perDayCost, remainingDays, proratedCost, proratedCostInCents };
        });
    }
}
CommonHelper.algorithm = "aes-256-cbc";
CommonHelper.phoneUtil = google_libphonenumber_1.PhoneNumberUtil.getInstance();
CommonHelper.breachedPasswordCache = new Map();
exports.default = CommonHelper;
