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
exports.MetaService = void 0;
const axios_1 = __importDefault(require("axios"));
const crypto_1 = __importDefault(require("crypto"));
const metaConfig_1 = require("../config/metaConfig");
class MetaService {
    // ─── Token Exchange ────────────────────────────────────
    static exchangeCode(code_1, redirectUri_1) {
        return __awaiter(this, arguments, void 0, function* (code, redirectUri, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const params = {
                client_id: runtimeMetaConfig.appId,
                client_secret: runtimeMetaConfig.appSecret,
                code,
                redirect_uri: redirectUri,
            };
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/oauth/access_token`, { params });
                return response.data.access_token;
            }
            catch (error) {
                if (error.response) {
                    console.error("[MetaService] Token exchange failed:", JSON.stringify(error.response.data, null, 2));
                }
                throw error;
            }
        });
    }
    static debugToken(token_1) {
        return __awaiter(this, arguments, void 0, function* (token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/debug_token`, {
                    params: {
                        input_token: token,
                        access_token: `${runtimeMetaConfig.appId}|${runtimeMetaConfig.appSecret}`,
                    },
                });
                const data = response.data.data;
                if (data.granular_scopes) {
                }
                return data;
            }
            catch (error) {
                console.warn("[MetaService] debug_token failed:", error.message);
                return null;
            }
        });
    }
    // ─── System User Token ─────────────────────────────────
    static computeAppSecretProof(accessToken, appSecret) {
        return crypto_1.default
            .createHmac("sha256", appSecret)
            .update(accessToken)
            .digest("hex");
    }
    static installAppOnSystemUser(adminToken_1) {
        return __awaiter(this, arguments, void 0, function* (adminToken, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const systemUserId = runtimeMetaConfig.systemUserId;
            if (!systemUserId)
                throw new Error("META_SYSTEM_USER_ID is not configured");
            const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${systemUserId}/applications`, new URLSearchParams({
                business_app: runtimeMetaConfig.appId,
                access_token: adminToken,
            }));
            return response.data;
        });
    }
    static generateSystemUserToken(adminToken_1, scopes_1) {
        return __awaiter(this, arguments, void 0, function* (adminToken, scopes, expiring = false, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const systemUserId = runtimeMetaConfig.systemUserId;
            if (!systemUserId)
                throw new Error("META_SYSTEM_USER_ID is not configured");
            const proof = MetaService.computeAppSecretProof(adminToken, runtimeMetaConfig.appSecret);
            const params = {
                business_app: runtimeMetaConfig.appId,
                scope: scopes.join(","),
                appsecret_proof: proof,
                access_token: adminToken,
            };
            if (expiring) {
                params.set_token_expires_in_60_days = "true";
            }
            const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${systemUserId}/access_tokens`, new URLSearchParams(params));
            return response.data.access_token;
        });
    }
    static refreshSystemUserToken(systemUserToken_1) {
        return __awaiter(this, arguments, void 0, function* (systemUserToken, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/oauth/access_token`, {
                params: {
                    grant_type: "fb_exchange_token",
                    client_id: runtimeMetaConfig.appId,
                    client_secret: runtimeMetaConfig.appSecret,
                    set_token_expires_in_60_days: "true",
                    fb_exchange_token: systemUserToken,
                },
            });
            return response.data.access_token;
        });
    }
    // ─── Business & Pages ──────────────────────────────────
    static getBusinesses(token_1) {
        return __awaiter(this, arguments, void 0, function* (token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/me/businesses`, { params: { access_token: token } });
                const businesses = response.data.data;
                if (businesses && businesses.length > 0) {
                    return businesses;
                }
            }
            catch (error) {
                console.warn("[MetaService] /me/businesses failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
            }
            if (runtimeMetaConfig.businessId) {
                return [{ id: runtimeMetaConfig.businessId, name: "My Country Mobile" }];
            }
            return [];
        });
    }
    static getPages(token_1) {
        return __awaiter(this, arguments, void 0, function* (token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/me/accounts`, { params: { fields: "id,name,access_token", access_token: token } });
                return response.data.data;
            }
            catch (error) {
                console.error("[MetaService] getPages failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                throw error;
            }
        });
    }
    static getInstagram(pageId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                    params: { fields: "instagram_business_account", access_token: token },
                });
                return response.data.instagram_business_account;
            }
            catch (error) {
                console.error("[MetaService] getInstagram failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                return null;
            }
        });
    }
    // ─── WhatsApp ──────────────────────────────────────────
    static getWhatsAppMessageTemplates(whatsAppTemplateId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (whatsAppTemplateId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const version = runtimeMetaConfig.oauthVersion.trim();
            const graphUrl = runtimeMetaConfig.graphUrl.replace(/\/$/, "").replace(/\/v\d+\.\d+$/, "");
            if (!graphUrl || !version || !whatsAppTemplateId) {
                throw new Error("WhatsApp message template configuration is incomplete.");
            }
            const response = yield axios_1.default.get(`${graphUrl}/${version}/${whatsAppTemplateId}/message_templates`, { params: { access_token: token } });
            return response.data;
        });
    }
    static getWABA(businessId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (businessId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${businessId}/owned_whatsapp_business_accounts`, { params: { access_token: token } });
                return response.data.data;
            }
            catch (error) {
                console.error("[MetaService] getWABA failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                throw error;
            }
        });
    }
    static getPhoneNumbers(wabaId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (wabaId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${wabaId}/phone_numbers`, { params: { access_token: token } });
                return response.data.data;
            }
            catch (error) {
                console.error("[MetaService] getPhoneNumbers failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                throw error;
            }
        });
    }
    static subscribeAppToWABA(wabaId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (wabaId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${wabaId}/subscribed_apps`, { access_token: token });
                return response.data;
            }
            catch (error) {
                console.error("[MetaService] subscribeAppToWABA failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                throw error;
            }
        });
    }
    static registerPhoneNumber(phoneNumberId_1, pin_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (phoneNumberId, pin, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${phoneNumberId}/register`, { messaging_product: "whatsapp", pin }, { headers: { Authorization: `Bearer ${token}` } });
                return response.data;
            }
            catch (error) {
                console.error("[MetaService] registerPhoneNumber failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                return null;
            }
        });
    }
    // ─── Messenger ─────────────────────────────────────────
    static subscribePageToWebhook(pageId_1, pageAccessToken_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, pageAccessToken, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${pageId}/subscribed_apps`, {
                    subscribed_fields: "messages,messaging_postbacks,message_deliveries,message_reads",
                }, { params: { access_token: pageAccessToken } });
                return response.data;
            }
            catch (error) {
                console.error("[MetaService] subscribePageToWebhook failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                return null;
            }
        });
    }
}
exports.MetaService = MetaService;
