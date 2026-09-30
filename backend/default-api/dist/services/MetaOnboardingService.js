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
Object.defineProperty(exports, "__esModule", { value: true });
exports.MetaOnboardingService = void 0;
const MetaService_1 = require("./MetaService");
const IG_PERMISSIONS = ["instagram_basic", "instagram_manage_messages"];
const MESSENGER_PERMISSIONS = [
    "pages_show_list",
    "pages_messaging",
    "pages_manage_metadata",
];
const WHATSAPP_PERMISSIONS = [
    "whatsapp_business_management",
    "whatsapp_business_messaging",
];
class MetaOnboardingService {
    static permissionEntries(tokenInfo) {
        return Array.isArray(tokenInfo === null || tokenInfo === void 0 ? void 0 : tokenInfo.granular_scopes)
            ? tokenInfo.granular_scopes
            : [];
    }
    static hasPermission(tokenInfo, scope, targetId) {
        var _a;
        const entries = MetaOnboardingService.permissionEntries(tokenInfo).filter((entry) => entry.scope === scope);
        if (entries.length > 0) {
            const targetedEntries = entries.filter((entry) => Array.isArray(entry.target_ids) && entry.target_ids.length > 0);
            if (targetedEntries.length === 0)
                return true;
            return Boolean(targetId &&
                targetedEntries.some((entry) => { var _a; return (_a = entry.target_ids) === null || _a === void 0 ? void 0 : _a.includes(targetId); }));
        }
        return Boolean((_a = tokenInfo === null || tokenInfo === void 0 ? void 0 : tokenInfo.scopes) === null || _a === void 0 ? void 0 : _a.includes(scope));
    }
    static targetIds(tokenInfo, scopes) {
        const ids = new Set();
        for (const entry of MetaOnboardingService.permissionEntries(tokenInfo)) {
            if (entry.scope &&
                scopes.includes(entry.scope) &&
                Array.isArray(entry.target_ids)) {
                for (const id of entry.target_ids)
                    ids.add(id);
            }
        }
        return [...ids];
    }
    static permissionMap(tokenInfo, scopes, targetId) {
        return Object.fromEntries(scopes.map((scope) => [
            scope,
            MetaOnboardingService.hasPermission(tokenInfo, scope, targetId),
        ]));
    }
    static hasAllPermissions(permissions) {
        return Object.values(permissions).every(Boolean);
    }
    static resolvePageBusiness(page, token, runtimeMetaConfig) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const directBusinessId = ((_a = page === null || page === void 0 ? void 0 : page.business) === null || _a === void 0 ? void 0 : _a.id) ||
                ((page === null || page === void 0 ? void 0 : page.id)
                    ? yield MetaService_1.MetaService.getPageBusiness(page.id, token, runtimeMetaConfig)
                    : null);
            if (directBusinessId)
                return directBusinessId;
            if (!(page === null || page === void 0 ? void 0 : page.id))
                return null;
            const businesses = yield MetaService_1.MetaService.getBusinesses(token, runtimeMetaConfig);
            const seen = new Set();
            for (const business of businesses) {
                if (!(business === null || business === void 0 ? void 0 : business.id) || seen.has(business.id))
                    continue;
                seen.add(business.id);
                const pages = yield MetaService_1.MetaService.getBusinessPages(business.id, token, runtimeMetaConfig);
                if (pages.some((candidatePage) => candidatePage.id === page.id)) {
                    return business.id;
                }
            }
            return null;
        });
    }
    static ensurePageSubscription(pageId, pageAccessToken, runtimeMetaConfig) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!pageAccessToken)
                return false;
            let subscribed = yield MetaService_1.MetaService.getPageSubscriptionStatus(pageId, pageAccessToken, runtimeMetaConfig);
            if (!subscribed) {
                subscribed = Boolean(yield MetaService_1.MetaService.subscribePageToWebhook(pageId, pageAccessToken, runtimeMetaConfig));
            }
            return subscribed;
        });
    }
    static ensureWabaSubscription(wabaId, token, runtimeMetaConfig) {
        return __awaiter(this, void 0, void 0, function* () {
            let subscribed = yield MetaService_1.MetaService.getWABASubscriptionStatus(wabaId, token, runtimeMetaConfig);
            if (!subscribed) {
                subscribed = Boolean(yield MetaService_1.MetaService.subscribeAppToWABA(wabaId, token, runtimeMetaConfig));
            }
            return subscribed;
        });
    }
    static isPhoneRegistered(phone) {
        if ((phone === null || phone === void 0 ? void 0 : phone.is_registered) === true)
            return true;
        const status = String((phone === null || phone === void 0 ? void 0 : phone.status) || "").toUpperCase();
        return ["CONNECTED", "ACTIVE", "REGISTERED"].includes(status);
    }
    static generateInstagramSystemToken(token, runtimeMetaConfig) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!runtimeMetaConfig.systemUserId)
                return null;
            try {
                yield MetaService_1.MetaService.installAppOnSystemUser(token, runtimeMetaConfig);
                return yield MetaService_1.MetaService.generateSystemUserToken(token, [
                    "business_management",
                    "instagram_basic",
                    "instagram_manage_comments",
                    "instagram_manage_insights",
                    "instagram_manage_messages",
                    "instagram_content_publish",
                    "pages_show_list",
                    "pages_read_engagement",
                    "pages_messaging",
                ], false, runtimeMetaConfig);
            }
            catch (_a) {
                console.warn("[MetaOnboarding] System user token unavailable; using user token");
                return null;
            }
        });
    }
    static onboardInstagram(tenantId, token, tokenInfo, runtimeMetaConfig, saveResource) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            let pages = [];
            try {
                pages = yield MetaService_1.MetaService.getPages(token, runtimeMetaConfig);
            }
            catch (_b) {
                console.warn("[MetaOnboarding] Instagram Page discovery unavailable; continuing per account");
            }
            const pageMappings = [];
            for (const page of pages) {
                pageMappings.push({
                    page,
                    instagram: yield MetaService_1.MetaService.getInstagram(page.id, token, runtimeMetaConfig),
                });
            }
            const discoveredIds = new Set(MetaOnboardingService.targetIds(tokenInfo, IG_PERMISSIONS));
            if (discoveredIds.size === 0) {
                for (const mapping of pageMappings) {
                    if ((_a = mapping.instagram) === null || _a === void 0 ? void 0 : _a.id)
                        discoveredIds.add(mapping.instagram.id);
                }
            }
            const systemUserToken = yield MetaOnboardingService.generateInstagramSystemToken(token, runtimeMetaConfig);
            const pageSubscriptionCache = new Map();
            const accounts = [];
            for (const instagramId of discoveredIds) {
                const mapping = pageMappings.find((item) => { var _a; return ((_a = item.instagram) === null || _a === void 0 ? void 0 : _a.id) === instagramId; });
                const page = mapping === null || mapping === void 0 ? void 0 : mapping.page;
                const details = (mapping === null || mapping === void 0 ? void 0 : mapping.instagram) ||
                    (yield MetaService_1.MetaService.getInstagramDetails(instagramId, token, runtimeMetaConfig));
                const permissions = MetaOnboardingService.permissionMap(tokenInfo, IG_PERMISSIONS, instagramId);
                const pageId = (page === null || page === void 0 ? void 0 : page.id) || null;
                const businessId = page
                    ? yield MetaOnboardingService.resolvePageBusiness(page, token, runtimeMetaConfig)
                    : null;
                const pageAccessToken = (page === null || page === void 0 ? void 0 : page.access_token) || null;
                let subscribed = false;
                let errorCode = null;
                let errorMessage = null;
                if (!pageId) {
                    errorCode = "INSTAGRAM_PAGE_NOT_FOUND";
                    errorMessage =
                        "Unable to find the Facebook Page connected to this Instagram account.";
                }
                else {
                    if (!pageSubscriptionCache.has(pageId)) {
                        pageSubscriptionCache.set(pageId, yield MetaOnboardingService.ensurePageSubscription(pageId, pageAccessToken, runtimeMetaConfig));
                    }
                    subscribed = pageSubscriptionCache.get(pageId) || false;
                }
                const status = !pageId
                    ? "NEEDS_ATTENTION"
                    : !MetaOnboardingService.hasAllPermissions(permissions)
                        ? "NEEDS_PERMISSION"
                        : !subscribed
                            ? "PARTIAL"
                            : "ACTIVE";
                const account = Object.assign({ instagramId,
                    pageId,
                    businessId, username: (details === null || details === void 0 ? void 0 : details.username) || null, permissions: {
                        instagramBasic: permissions.instagram_basic,
                        instagramManageMessages: permissions.instagram_manage_messages,
                    }, subscribed,
                    status }, (errorCode ? { errorCode, message: errorMessage } : {}));
                try {
                    yield saveResource({
                        tenantId,
                        channel: "instagram",
                        businessId,
                        wabaId: null,
                        phoneNumberId: null,
                        pageId,
                        pageName: (page === null || page === void 0 ? void 0 : page.name) || null,
                        pageAccessToken,
                        instagramId,
                        username: (details === null || details === void 0 ? void 0 : details.username) || null,
                        phoneNumber: null,
                        displayPhoneNumber: null,
                        verifiedName: null,
                        accessToken: token,
                        systemUserToken,
                        wabaSubscribed: false,
                        phoneRegistered: false,
                        subscribed,
                        permissions: account.permissions,
                        phoneRegisterStatus: status,
                        errorCode,
                        errorMessage,
                    });
                }
                catch (_c) {
                    account.status = "ERROR";
                    account.errorCode = "STORAGE_ERROR";
                    account.message = "Unable to store the Instagram configuration.";
                }
                accounts.push(account);
            }
            return { success: true, channel: "instagram", status: "completed", accounts };
        });
    }
    static onboardMessenger(tenantId, token, tokenInfo, runtimeMetaConfig, saveResource) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            let pages = [];
            try {
                pages = yield MetaService_1.MetaService.getPages(token, runtimeMetaConfig);
            }
            catch (_e) {
                console.warn("[MetaOnboarding] Messenger Page discovery unavailable; continuing per Page target");
            }
            const discoveredPageIds = MetaOnboardingService.targetIds(tokenInfo, MESSENGER_PERMISSIONS);
            const pagesById = new Map(pages.map((page) => [page.id, page]));
            const pageIds = discoveredPageIds.length
                ? discoveredPageIds
                : pages.map((page) => page.id);
            const accounts = [];
            for (const pageId of pageIds) {
                const page = pagesById.get(pageId) ||
                    (yield MetaService_1.MetaService.getPage(pageId, token, runtimeMetaConfig));
                const permissions = MetaOnboardingService.permissionMap(tokenInfo, MESSENGER_PERMISSIONS, pageId);
                const pageAccessToken = (page === null || page === void 0 ? void 0 : page.access_token) || null;
                const businessId = page
                    ? yield MetaOnboardingService.resolvePageBusiness(page, token, runtimeMetaConfig)
                    : null;
                const subscribed = page
                    ? yield MetaOnboardingService.ensurePageSubscription(pageId, pageAccessToken, runtimeMetaConfig)
                    : false;
                const status = !page
                    ? "NEEDS_ATTENTION"
                    : !MetaOnboardingService.hasAllPermissions(permissions)
                        ? "NEEDS_PERMISSION"
                        : !subscribed
                            ? "PARTIAL"
                            : "ACTIVE";
                const errorCode = page ? null : "PAGE_NOT_FOUND";
                const errorMessage = page
                    ? null
                    : "The Facebook Page was not returned by Meta for this authorization.";
                const account = Object.assign({ pageId, pageName: (page === null || page === void 0 ? void 0 : page.name) || null, businessId, permissions: {
                        pagesShowList: permissions.pages_show_list,
                        pagesMessaging: permissions.pages_messaging,
                        pagesManageMetadata: permissions.pages_manage_metadata,
                    }, subscribed,
                    status }, (errorCode ? { errorCode, message: errorMessage } : {}));
                try {
                    yield saveResource({
                        tenantId,
                        channel: "messenger",
                        businessId,
                        wabaId: null,
                        phoneNumberId: null,
                        pageId,
                        pageName: (page === null || page === void 0 ? void 0 : page.name) || null,
                        pageAccessToken,
                        instagramId: null,
                        username: null,
                        phoneNumber: null,
                        displayPhoneNumber: null,
                        verifiedName: null,
                        accessToken: token,
                        systemUserToken: null,
                        wabaSubscribed: false,
                        phoneRegistered: false,
                        subscribed,
                        permissions: account.permissions,
                        phoneRegisterStatus: status,
                        errorCode,
                        errorMessage,
                    });
                }
                catch (error) {
                    console.error("[MetaOnboarding] Messenger storage failed", {
                        name: error === null || error === void 0 ? void 0 : error.name,
                        message: error === null || error === void 0 ? void 0 : error.message,
                        code: ((_a = error === null || error === void 0 ? void 0 : error.parent) === null || _a === void 0 ? void 0 : _a.code) || ((_b = error === null || error === void 0 ? void 0 : error.original) === null || _b === void 0 ? void 0 : _b.code),
                        sqlMessage: ((_c = error === null || error === void 0 ? void 0 : error.parent) === null || _c === void 0 ? void 0 : _c.sqlMessage) || ((_d = error === null || error === void 0 ? void 0 : error.original) === null || _d === void 0 ? void 0 : _d.sqlMessage),
                    });
                    account.status = "ERROR";
                    account.errorCode = "STORAGE_ERROR";
                    account.message = "Unable to store the Facebook Page configuration.";
                }
                accounts.push(account);
            }
            return { success: true, channel: "messenger", status: "completed", accounts };
        });
    }
    static onboardWhatsApp(tenantId, token, tokenInfo, runtimeMetaConfig, saveResource) {
        return __awaiter(this, void 0, void 0, function* () {
            const businesses = yield MetaService_1.MetaService.getBusinesses(token, runtimeMetaConfig);
            const wabasById = new Map();
            const businessCandidates = [...businesses];
            if (runtimeMetaConfig.businessId &&
                !businessCandidates.some((business) => business.id === runtimeMetaConfig.businessId)) {
                businessCandidates.push({
                    id: runtimeMetaConfig.businessId,
                    name: "Configured business",
                });
            }
            for (const business of businessCandidates) {
                try {
                    const wabas = yield MetaService_1.MetaService.getWABA(business.id, token, runtimeMetaConfig);
                    for (const waba of wabas) {
                        if ((waba === null || waba === void 0 ? void 0 : waba.id) && !wabasById.has(waba.id)) {
                            wabasById.set(waba.id, {
                                waba,
                                businessId: business.id || null,
                            });
                        }
                    }
                }
                catch (_a) {
                    console.error("[MetaOnboarding] WABA discovery failed", {
                        businessId: business.id,
                    });
                }
            }
            for (const wabaId of MetaOnboardingService.targetIds(tokenInfo, WHATSAPP_PERMISSIONS)) {
                if (!wabasById.has(wabaId)) {
                    const waba = yield MetaService_1.MetaService.getWABAById(wabaId, token, runtimeMetaConfig);
                    wabasById.set(wabaId, {
                        waba,
                        businessId: waba.businessId || null,
                    });
                }
            }
            const registrationPin = String(process.env.META_WHATSAPP_REGISTRATION_PIN || "").trim();
            const accounts = [];
            for (const { waba, businessId } of wabasById.values()) {
                const wabaId = waba.id;
                const permissions = MetaOnboardingService.permissionMap(tokenInfo, WHATSAPP_PERMISSIONS, wabaId);
                let subscribed = false;
                let phones = [];
                try {
                    subscribed = yield MetaOnboardingService.ensureWabaSubscription(wabaId, token, runtimeMetaConfig);
                    phones = yield MetaService_1.MetaService.getPhoneNumbers(wabaId, token, runtimeMetaConfig);
                }
                catch (_b) {
                    console.error("[MetaOnboarding] WABA setup failed", { wabaId });
                }
                const responseWaba = {
                    businessId,
                    wabaId,
                    subscribed,
                    permissions: {
                        whatsappBusinessManagement: permissions.whatsapp_business_management,
                        whatsappBusinessMessaging: permissions.whatsapp_business_messaging,
                    },
                    phones: [],
                };
                for (const phone of phones) {
                    const phoneNumberId = phone === null || phone === void 0 ? void 0 : phone.id;
                    if (!phoneNumberId)
                        continue;
                    let registered = MetaOnboardingService.isPhoneRegistered(phone);
                    if (!registered && registrationPin) {
                        registered = Boolean(yield MetaService_1.MetaService.registerPhoneNumber(phoneNumberId, registrationPin, token, runtimeMetaConfig));
                    }
                    const status = !MetaOnboardingService.hasAllPermissions(permissions)
                        ? "NEEDS_PERMISSION"
                        : !registered || !subscribed
                            ? "PARTIAL"
                            : "ACTIVE";
                    const phoneResponse = {
                        phoneNumberId,
                        phoneNumber: phone.phone_number || phone.display_phone_number || null,
                        displayPhoneNumber: phone.display_phone_number || null,
                        verifiedName: phone.verified_name || null,
                        registered,
                        subscribed,
                        status,
                    };
                    try {
                        yield saveResource({
                            tenantId,
                            channel: "whatsapp",
                            businessId,
                            wabaId,
                            phoneNumberId,
                            pageId: null,
                            pageName: null,
                            pageAccessToken: null,
                            instagramId: null,
                            username: null,
                            phoneNumber: phoneResponse.phoneNumber,
                            displayPhoneNumber: phoneResponse.displayPhoneNumber,
                            verifiedName: phoneResponse.verifiedName,
                            accessToken: token,
                            systemUserToken: null,
                            wabaSubscribed: subscribed,
                            phoneRegistered: registered,
                            subscribed,
                            permissions: responseWaba.permissions,
                            phoneRegisterStatus: status,
                            errorCode: null,
                            errorMessage: null,
                        });
                    }
                    catch (_c) {
                        phoneResponse.status = "ERROR";
                        phoneResponse.errorCode = "STORAGE_ERROR";
                        phoneResponse.message =
                            "Unable to store the WhatsApp phone configuration.";
                    }
                    responseWaba.phones.push(phoneResponse);
                }
                if (responseWaba.phones.length === 0) {
                    responseWaba.status = "PARTIAL";
                    responseWaba.errorCode = "PHONE_NUMBERS_NOT_FOUND";
                }
                else {
                    const statuses = responseWaba.phones.map((phone) => phone.status);
                    responseWaba.status = statuses.every((status) => status === "ACTIVE")
                        ? "ACTIVE"
                        : "PARTIAL";
                }
                accounts.push(responseWaba);
            }
            return { success: true, channel: "whatsapp", status: "completed", accounts };
        });
    }
    static connect(code, tenantId, redirectUri, channel, runtimeMetaConfig, saveResource) {
        return __awaiter(this, void 0, void 0, function* () {
            const token = yield MetaService_1.MetaService.exchangeCode(code, redirectUri, runtimeMetaConfig);
            const tokenInfo = (yield MetaService_1.MetaService.debugToken(token, runtimeMetaConfig));
            if (channel === "instagram") {
                return MetaOnboardingService.onboardInstagram(tenantId, token, tokenInfo, runtimeMetaConfig, saveResource);
            }
            if (channel === "messenger") {
                return MetaOnboardingService.onboardMessenger(tenantId, token, tokenInfo, runtimeMetaConfig, saveResource);
            }
            return MetaOnboardingService.onboardWhatsApp(tenantId, token, tokenInfo, runtimeMetaConfig, saveResource);
        });
    }
}
exports.MetaOnboardingService = MetaOnboardingService;
