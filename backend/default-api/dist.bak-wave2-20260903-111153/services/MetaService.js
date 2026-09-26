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
    static redact(value) {
        if (Array.isArray(value))
            return value.map((item) => MetaService.redact(item));
        if (!value || typeof value !== "object")
            return value;
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [
            key,
            /(access[_-]?token|token|secret|authorization|password|pin)/i.test(key)
                ? "[REDACTED]"
                : MetaService.redact(item),
        ]));
    }
    static logError(label, error) {
        var _a;
        console.error(`[MetaService] ${label}:`, MetaService.redact(((_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.data) || (error === null || error === void 0 ? void 0 : error.message) || error));
    }
    static getCollection(path, params, runtimeMetaConfig) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const items = [];
            let nextUrl = `${runtimeMetaConfig.graphUrl}/${path.replace(/^\//, "")}`;
            let nextParams = params;
            const visited = new Set();
            while (nextUrl && !visited.has(nextUrl) && visited.size < 100) {
                visited.add(nextUrl);
                const response = yield axios_1.default.get(nextUrl, {
                    params: nextParams,
                });
                const page = response.data || {};
                if (Array.isArray(page.data))
                    items.push(...page.data);
                nextUrl = (_a = page.paging) === null || _a === void 0 ? void 0 : _a.next;
                nextParams = undefined;
            }
            return items;
        });
    }
    static isCurrentAppSubscribed(payload, runtimeMetaConfig) {
        const data = payload === null || payload === void 0 ? void 0 : payload.data;
        if (Array.isArray(data)) {
            const appIds = data
                .map((item) => { var _a; return (item === null || item === void 0 ? void 0 : item.id) || (item === null || item === void 0 ? void 0 : item.app_id) || ((_a = item === null || item === void 0 ? void 0 : item.application) === null || _a === void 0 ? void 0 : _a.id); })
                .filter((id) => typeof id === "string");
            return appIds.length > 0
                ? appIds.includes(runtimeMetaConfig.appId)
                : data.length > 0;
        }
        return (payload === null || payload === void 0 ? void 0 : payload.subscribed) === true || (payload === null || payload === void 0 ? void 0 : payload.success) === true;
    }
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
                MetaService.logError("Token exchange failed", error);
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
                return response.data.data;
            }
            catch (error) {
                MetaService.logError("debug_token failed", error);
                return null;
            }
        });
    }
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
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${systemUserId}/applications`, new URLSearchParams({
                    business_app: runtimeMetaConfig.appId,
                    access_token: adminToken,
                }));
                return response.data;
            }
            catch (error) {
                MetaService.logError("installAppOnSystemUser failed", error);
                throw error;
            }
        });
    }
    static generateSystemUserToken(adminToken_1, scopes_1) {
        return __awaiter(this, arguments, void 0, function* (adminToken, scopes, expiring = false, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const systemUserId = runtimeMetaConfig.systemUserId;
            if (!systemUserId)
                throw new Error("META_SYSTEM_USER_ID is not configured");
            const params = {
                business_app: runtimeMetaConfig.appId,
                scope: scopes.join(","),
                appsecret_proof: MetaService.computeAppSecretProof(adminToken, runtimeMetaConfig.appSecret),
                access_token: adminToken,
            };
            if (expiring)
                params.set_token_expires_in_60_days = "true";
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${systemUserId}/access_tokens`, new URLSearchParams(params));
                return response.data.access_token;
            }
            catch (error) {
                MetaService.logError("generateSystemUserToken failed", error);
                throw error;
            }
        });
    }
    static refreshSystemUserToken(systemUserToken_1) {
        return __awaiter(this, arguments, void 0, function* (systemUserToken, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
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
            }
            catch (error) {
                MetaService.logError("refreshSystemUserToken failed", error);
                throw error;
            }
        });
    }
    static getBusinesses(token_1) {
        return __awaiter(this, arguments, void 0, function* (token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const businesses = yield MetaService.getCollection("/me/businesses", { fields: "id,name", access_token: token }, runtimeMetaConfig);
                if (businesses.length > 0)
                    return businesses;
            }
            catch (error) {
                MetaService.logError("/me/businesses failed", error);
            }
            if (runtimeMetaConfig.businessId) {
                return [{ id: runtimeMetaConfig.businessId, name: "Configured business" }];
            }
            return [];
        });
    }
    static getPages(token_1) {
        return __awaiter(this, arguments, void 0, function* (token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                return yield MetaService.getCollection("/me/accounts", { fields: "id,name,access_token", access_token: token }, runtimeMetaConfig);
            }
            catch (error) {
                MetaService.logError("getPages failed", error);
                throw error;
            }
        });
    }
    static getPage(pageId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                    params: { fields: "id,name,access_token", access_token: token },
                });
                return response.data || null;
            }
            catch (error) {
                MetaService.logError(`getPage failed for page ${pageId}`, error);
                return null;
            }
        });
    }
    static getPageBusiness(pageId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a, _b;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                    params: { fields: "id,business{id,name}", access_token: token },
                });
                return (((_b = (_a = response.data) === null || _a === void 0 ? void 0 : _a.business) === null || _b === void 0 ? void 0 : _b.id) || null);
            }
            catch (error) {
                MetaService.logError(`getPageBusiness failed for page ${pageId}`, error);
                return null;
            }
        });
    }
    static getBusinessPages(businessId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (businessId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const pagesById = new Map();
            for (const edge of ["owned_pages", "client_pages"]) {
                try {
                    const pages = yield MetaService.getCollection(`/${businessId}/${edge}`, { fields: "id,name", access_token: token }, runtimeMetaConfig);
                    for (const page of pages) {
                        if (page.id)
                            pagesById.set(page.id, page);
                    }
                }
                catch (error) {
                    MetaService.logError(`getBusinessPages failed for business ${businessId} edge ${edge}`, error);
                }
            }
            return [...pagesById.values()];
        });
    }
    static getInstagram(pageId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                    params: {
                        fields: "id,instagram_business_account{id,username,name}",
                        access_token: token,
                    },
                });
                return ((_a = response.data) === null || _a === void 0 ? void 0 : _a.instagram_business_account) || null;
            }
            catch (error) {
                MetaService.logError(`getInstagram failed for page ${pageId}`, error);
                return null;
            }
        });
    }
    static getInstagramDetails(instagramId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (instagramId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${instagramId}`, {
                    params: {
                        fields: "id,username,name,profile_picture_url",
                        access_token: token,
                    },
                });
                return response.data;
            }
            catch (error) {
                MetaService.logError(`getInstagramDetails failed for Instagram ${instagramId}`, error);
                return { id: instagramId };
            }
        });
    }
    static getWhatsAppMessageTemplates(whatsAppTemplateId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (whatsAppTemplateId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const version = runtimeMetaConfig.oauthVersion.trim();
            const graphUrl = runtimeMetaConfig.graphUrl
                .replace(/\/$/, "")
                .replace(/\/v\d+\.\d+$/, "");
            if (!graphUrl || !version || !whatsAppTemplateId) {
                throw new Error("WhatsApp message template configuration is incomplete.");
            }
            const response = yield axios_1.default.get(`${graphUrl}/${version}/${whatsAppTemplateId}/message_templates`, { params: { access_token: token } });
            return response.data;
        });
    }
    static getWABA(businessId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (businessId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                return yield MetaService.getCollection(`/${businessId}/owned_whatsapp_business_accounts`, { fields: "id,name", access_token: token }, runtimeMetaConfig);
            }
            catch (error) {
                MetaService.logError(`getWABA failed for business ${businessId}`, error);
                throw error;
            }
        });
    }
    static getWABAById(wabaId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (wabaId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            var _a, _b, _c;
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${wabaId}`, {
                    params: {
                        fields: "id,name,owner_business,owner_business_info,business{id,name}",
                        access_token: token,
                    },
                });
                const waba = response.data || { id: wabaId };
                const ownerBusinessId = typeof waba.owner_business === "string"
                    ? waba.owner_business
                    : (_a = waba.owner_business) === null || _a === void 0 ? void 0 : _a.id;
                const ownerBusinessInfoId = typeof waba.owner_business_info === "string"
                    ? waba.owner_business_info
                    : (_b = waba.owner_business_info) === null || _b === void 0 ? void 0 : _b.id;
                return Object.assign(Object.assign({}, waba), { businessId: ownerBusinessId || ownerBusinessInfoId || ((_c = waba.business) === null || _c === void 0 ? void 0 : _c.id) || null });
            }
            catch (error) {
                MetaService.logError(`getWABAById failed for WABA ${wabaId}`, error);
                return { id: wabaId, businessId: null };
            }
        });
    }
    static getPhoneNumbers(wabaId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (wabaId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                return yield MetaService.getCollection(`/${wabaId}/phone_numbers`, {
                    fields: "id,display_phone_number,phone_number,verified_name,status,code_verification_status",
                    access_token: token,
                }, runtimeMetaConfig);
            }
            catch (error) {
                MetaService.logError(`getPhoneNumbers failed for WABA ${wabaId}`, error);
                throw error;
            }
        });
    }
    static getWABASubscriptionStatus(wabaId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (wabaId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${wabaId}/subscribed_apps`, { params: { access_token: token } });
                return MetaService.isCurrentAppSubscribed(response.data, runtimeMetaConfig);
            }
            catch (error) {
                MetaService.logError(`getWABASubscriptionStatus failed for WABA ${wabaId}`, error);
                return false;
            }
        });
    }
    static subscribeAppToWABA(wabaId_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (wabaId, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${wabaId}/subscribed_apps`, { access_token: token });
                return response.data;
            }
            catch (error) {
                MetaService.logError(`subscribeAppToWABA failed for WABA ${wabaId}`, error);
                return null;
            }
        });
    }
    static registerPhoneNumber(phoneNumberId_1, pin_1, token_1) {
        return __awaiter(this, arguments, void 0, function* (phoneNumberId, pin, token, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${phoneNumberId}/register`, { messaging_product: "whatsapp", pin }, { headers: { Authorization: `Bearer ${token}` } });
                return response.data;
            }
            catch (error) {
                MetaService.logError(`registerPhoneNumber failed for phone ${phoneNumberId}`, error);
                return null;
            }
        });
    }
    static getPageSubscriptionStatus(pageId_1, pageAccessToken_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, pageAccessToken, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.get(`${runtimeMetaConfig.graphUrl}/${pageId}/subscribed_apps`, { params: { access_token: pageAccessToken } });
                return MetaService.isCurrentAppSubscribed(response.data, runtimeMetaConfig);
            }
            catch (error) {
                MetaService.logError(`getPageSubscriptionStatus failed for page ${pageId}`, error);
                return false;
            }
        });
    }
    static subscribePageToWebhook(pageId_1, pageAccessToken_1) {
        return __awaiter(this, arguments, void 0, function* (pageId, pageAccessToken, runtimeMetaConfig = metaConfig_1.metaConfig) {
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.graphUrl}/${pageId}/subscribed_apps`, {
                    subscribed_fields: "messages,messaging_postbacks,message_deliveries,message_reads",
                }, { params: { access_token: pageAccessToken } });
                return response.data;
            }
            catch (error) {
                MetaService.logError(`subscribePageToWebhook failed for page ${pageId}`, error);
                return null;
            }
        });
    }
    static sendInstagramTextMessage(_a) {
        return __awaiter(this, arguments, void 0, function* ({ accessToken, recipientId, text, tag, instagramId, }, runtimeMetaConfig = metaConfig_1.metaConfig) {
            const endpointTarget = (instagramId === null || instagramId === void 0 ? void 0 : instagramId.trim()) || "me";
            const payload = {
                recipient: { id: recipientId },
                message: { text },
            };
            if (tag)
                payload.tag = tag;
            try {
                const response = yield axios_1.default.post(`${runtimeMetaConfig.instagramGraphUrl}/${endpointTarget}/messages`, payload, { headers: { Authorization: `Bearer ${accessToken}` } });
                return response.data;
            }
            catch (error) {
                MetaService.logError("sendInstagramTextMessage failed", error);
                throw error;
            }
        });
    }
}
exports.MetaService = MetaService;
