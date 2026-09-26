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
const metaConfig_1 = require("../config/metaConfig");
const MetaService_1 = require("../services/MetaService");
const OmniChannel_1 = __importDefault(require("../models/OmniChannel"));
const BaseController_1 = __importDefault(require("./BaseController"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const User_1 = __importDefault(require("../models/User"));
class MetaController extends BaseController_1.default {
    static createError(message, status, details) {
        const error = new Error(message);
        error.status = status;
        error.details = details;
        return error;
    }
    static normalizeNonEmptyString(value, maxLength) {
        if (typeof value !== "string")
            return null;
        const normalized = value.trim();
        if (!normalized)
            return null;
        return typeof maxLength === "number"
            ? normalized.slice(0, maxLength)
            : normalized;
    }
    static buildOmniNumber(channel, tenantId, phone, instagram, page) {
        const candidates = [
            MetaController.normalizeNonEmptyString(phone === null || phone === void 0 ? void 0 : phone.display_phone_number, 100),
            MetaController.normalizeNonEmptyString(phone === null || phone === void 0 ? void 0 : phone.verified_name, 100),
            MetaController.normalizeNonEmptyString(phone === null || phone === void 0 ? void 0 : phone.id, 100),
            MetaController.normalizeNonEmptyString(instagram === null || instagram === void 0 ? void 0 : instagram.id, 100),
            MetaController.normalizeNonEmptyString(page === null || page === void 0 ? void 0 : page.id, 100),
            MetaController.normalizeNonEmptyString(`${channel || "whatsapp"}_${tenantId}`, 100),
        ];
        return candidates.find(Boolean) || "meta_channel";
    }
    static toIntegrationResponse(integration) {
        return {
            uuid: integration.uuid,
            tenantId: integration.tenant_uuid,
            channel: integration.type,
            businessId: integration.business_id,
            wabaId: integration.waba_id,
            phoneNumberId: integration.phone_number_id,
            pageId: integration.page_id,
            pageAccessToken: integration.page_access_token,
            instagramId: integration.instagram_id,
            accessToken: integration.access_token,
            systemUserToken: integration.system_user_token,
            wabaSubscribed: Boolean(integration.waba_subscribed),
            phoneRegistered: Boolean(integration.phone_registered),
        };
    }
    static resolveRedirectUri(req, tenantId) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const normalizedTenantId = MetaController.normalizeNonEmptyString(tenantId, 36) ||
                MetaController.normalizeNonEmptyString((_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid, 36);
            if (normalizedTenantId) {
                try {
                    const websiteUrl = yield CommonHelper_1.default.getWebsiteUrl(normalizedTenantId);
                    const normalizedWebsiteUrl = MetaController.normalizeNonEmptyString(websiteUrl);
                    if (normalizedWebsiteUrl) {
                        return `${normalizedWebsiteUrl.replace(/\/$/, "")}${MetaController.FACEBOOK_CALLBACK_PATH}`;
                    }
                }
                catch (error) {
                    console.warn(`[MetaController] Failed to resolve website URL for redirectUri (tenantId=${normalizedTenantId}):`, error);
                }
            }
            return `${MetaController.resolveBaseUrl(req)}${MetaController.FACEBOOK_CALLBACK_PATH}`;
        });
    }
    static resolveBaseUrl(req) {
        const envBaseUrl = (process.env.APP_BASE_URL || "").trim();
        if (envBaseUrl)
            return envBaseUrl.replace(/\/$/, "");
        const host = req.get("host") || `localhost:${process.env.PORT || 3000}`;
        return `${req.protocol}://${host}`;
    }
    static decodeState(state) {
        if (typeof state !== "string")
            return null;
        try {
            const decoded = Buffer.from(state, "base64url").toString("utf8");
            return JSON.parse(decoded);
        }
        catch (_a) {
            return null;
        }
    }
    static buildChannelMembers(authUser, existingMembers) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const memberMap = new Map();
            const normalizedExistingMembers = Array.isArray(existingMembers)
                ? existingMembers.filter((item) => item && typeof item === "object")
                : [];
            normalizedExistingMembers.forEach((member) => {
                var _a;
                const memberUserUuid = MetaController.normalizeNonEmptyString(member === null || member === void 0 ? void 0 : member.userUuid, 36);
                if (!memberUserUuid)
                    return;
                memberMap.set(memberUserUuid, {
                    email: MetaController.normalizeNonEmptyString(member === null || member === void 0 ? void 0 : member.email, 255) || "",
                    domain: MetaController.normalizeNonEmptyString(member === null || member === void 0 ? void 0 : member.domain, 255) || "",
                    fullName: MetaController.normalizeNonEmptyString(member === null || member === void 0 ? void 0 : member.fullName, 255) || "",
                    userUuid: memberUserUuid,
                    extension: MetaController.normalizeNonEmptyString(String((_a = member === null || member === void 0 ? void 0 : member.extension) !== null && _a !== void 0 ? _a : ""), 20) || "",
                    companyUuid: MetaController.normalizeNonEmptyString(member === null || member === void 0 ? void 0 : member.companyUuid, 36) || "",
                });
            });
            const userUuid = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.uuid, 36);
            const companyUuid = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.company_uuid, 36);
            const domain = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.domain, 255) || "";
            const role = (MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.role, 30) || "").toUpperCase();
            if (userUuid && companyUuid) {
                const firstName = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.first_name, 100) || "";
                const lastName = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.last_name, 100) || "";
                const fullName = `${firstName} ${lastName}`.trim();
                memberMap.set(userUuid, {
                    email: MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.email, 255) || "",
                    domain,
                    fullName,
                    userUuid,
                    extension: MetaController.normalizeNonEmptyString(String((_a = authUser === null || authUser === void 0 ? void 0 : authUser.extension) !== null && _a !== void 0 ? _a : ""), 20) || "",
                    companyUuid,
                });
            }
            if (companyUuid && role !== "ADMIN") {
                const adminUsers = yield User_1.default.findAll({
                    where: {
                        company_uuid: companyUuid,
                        role: "ADMIN",
                    },
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "extension",
                    ],
                });
                adminUsers.forEach((adminUser) => {
                    var _a;
                    const adminUserUuid = MetaController.normalizeNonEmptyString(adminUser === null || adminUser === void 0 ? void 0 : adminUser.uuid, 36);
                    const adminCompanyUuid = MetaController.normalizeNonEmptyString(adminUser === null || adminUser === void 0 ? void 0 : adminUser.company_uuid, 36);
                    if (!adminUserUuid || !adminCompanyUuid)
                        return;
                    const firstName = MetaController.normalizeNonEmptyString(adminUser === null || adminUser === void 0 ? void 0 : adminUser.first_name, 100) || "";
                    const lastName = MetaController.normalizeNonEmptyString(adminUser === null || adminUser === void 0 ? void 0 : adminUser.last_name, 100) || "";
                    const fullName = `${firstName} ${lastName}`.trim();
                    memberMap.set(adminUserUuid, {
                        email: MetaController.normalizeNonEmptyString(adminUser === null || adminUser === void 0 ? void 0 : adminUser.email, 255) || "",
                        domain,
                        fullName,
                        userUuid: adminUserUuid,
                        extension: MetaController.normalizeNonEmptyString(String((_a = adminUser === null || adminUser === void 0 ? void 0 : adminUser.extension) !== null && _a !== void 0 ? _a : ""), 20) || "",
                        companyUuid: adminCompanyUuid,
                    });
                });
            }
            return memberMap.size ? Array.from(memberMap.values()) : null;
        });
    }
    // ─── Core onboarding logic ─────────────────────────────
    static connectWithCode(code, tenantId, redirectUri, channel, createdBy, authUser) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const normalizedTenantId = MetaController.normalizeNonEmptyString(tenantId, 36) || tenantId.trim();
            const normalizedWebsiteUuid = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.website_uuid, 36);
            if (!normalizedTenantId) {
                throw MetaController.createError("tenantId is required", 422);
            }
            const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(normalizedTenantId || null, normalizedWebsiteUuid || null);
            // Step 1: Exchange code for user access token
            const token = yield MetaService_1.MetaService.exchangeCode(code, redirectUri, runtimeMetaConfig);
            yield MetaService_1.MetaService.debugToken(token, runtimeMetaConfig);
            // Step 2: Get Business (with fallback)
            const businesses = yield MetaService_1.MetaService.getBusinesses(token, runtimeMetaConfig);
            const business = businesses[0];
            if (!business) {
                throw new Error("No Meta business account found. Configure meta_business_id in omni details.");
            }
            // Step 3: Channel-specific asset discovery
            let waba = null;
            let phone = null;
            let wabaSubscribed = false;
            let phoneRegistered = false;
            let page = null;
            let pageAccessToken = null;
            let instagram = null;
            let systemUserToken = null;
            // ── WhatsApp flow ──
            if (channel === "whatsapp" || !channel) {
                try {
                    const wabas = yield MetaService_1.MetaService.getWABA(business.id, token, runtimeMetaConfig);
                    waba = (wabas === null || wabas === void 0 ? void 0 : wabas[0]) || null;
                    if (waba) {
                        // Subscribe app to WABA (required for webhooks)
                        yield MetaService_1.MetaService.subscribeAppToWABA(waba.id, token, runtimeMetaConfig);
                        wabaSubscribed = true;
                        const phones = yield MetaService_1.MetaService.getPhoneNumbers(waba.id, token, runtimeMetaConfig);
                        phone = (phones === null || phones === void 0 ? void 0 : phones[0]) || null;
                        if (phone) {
                            // Register phone number for Cloud API
                            const regResult = yield MetaService_1.MetaService.registerPhoneNumber(phone.id, "123456", token, runtimeMetaConfig);
                            phoneRegistered = !!regResult;
                        }
                    }
                }
                catch (error) {
                    console.warn("[MetaController] WhatsApp setup error:", error);
                }
            }
            // ── Pages (all channels need this) ──
            try {
                const pages = yield MetaService_1.MetaService.getPages(token, runtimeMetaConfig);
                page = (pages === null || pages === void 0 ? void 0 : pages[0]) || null;
                if (page) {
                    pageAccessToken = page.access_token || null;
                }
            }
            catch (error) {
                console.warn("[MetaController] No Facebook pages found");
            }
            // ── Instagram flow ──
            if (channel === "instagram" && page) {
                instagram = yield MetaService_1.MetaService.getInstagram(page.id, token, runtimeMetaConfig);
                // Generate system user token for server-side IG API calls
                if (runtimeMetaConfig.systemUserId) {
                    try {
                        // Install app on system user first
                        yield MetaService_1.MetaService.installAppOnSystemUser(token, runtimeMetaConfig);
                        // Generate non-expiring system user token with IG scopes
                        systemUserToken = yield MetaService_1.MetaService.generateSystemUserToken(token, [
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
                    catch (error) {
                        console.warn("[MetaController] System user token generation failed:", ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                        console.warn("[MetaController] Instagram will use user access token instead. " +
                            "To use system user tokens, create a system user in Business Settings " +
                            "and configure system_user_id for Meta runtime config.");
                    }
                }
            }
            // ── Messenger flow ──
            if (channel === "messenger" && page && pageAccessToken) {
                // Subscribe page to Messenger webhooks
                yield MetaService_1.MetaService.subscribePageToWebhook(page.id, pageAccessToken, runtimeMetaConfig);
                if (!instagram) {
                    instagram = yield MetaService_1.MetaService.getInstagram(page.id, token, runtimeMetaConfig);
                }
            }
            // Step 4: Save integration
            const resolvedChannel = channel || "whatsapp";
            const resolvedCreatedBy = MetaController.normalizeNonEmptyString(createdBy, 36) ||
                MetaController.normalizeNonEmptyString(normalizedTenantId, 36) ||
                "SYSTEM";
            const omniNumber = MetaController.buildOmniNumber(resolvedChannel, normalizedTenantId, phone, instagram, page);
            const normalizedBusinessId = MetaController.normalizeNonEmptyString(business === null || business === void 0 ? void 0 : business.id, 255);
            const normalizedPageId = MetaController.normalizeNonEmptyString(page === null || page === void 0 ? void 0 : page.id, 255);
            const channelMembers = yield MetaController.buildChannelMembers(authUser);
            const integrationPayload = {
                tenant_uuid: normalizedTenantId,
                company_uuid: normalizedTenantId,
                site_uuid: authUser === null || authUser === void 0 ? void 0 : authUser.site_uuid,
                user_uuid: resolvedCreatedBy,
                created_by: resolvedCreatedBy,
                name: MetaController.normalizeNonEmptyString(`${resolvedChannel} meta integration`, 100),
                username: MetaController.normalizeNonEmptyString(business === null || business === void 0 ? void 0 : business.name, 100),
                omni_number: omniNumber,
                type: resolvedChannel,
                number_app_id: MetaController.normalizeNonEmptyString(runtimeMetaConfig.appId, 100),
                token: MetaController.normalizeNonEmptyString(pageAccessToken, 255),
                business_id: normalizedBusinessId,
                waba_id: MetaController.normalizeNonEmptyString(waba === null || waba === void 0 ? void 0 : waba.id, 255),
                phone_number_id: MetaController.normalizeNonEmptyString(phone === null || phone === void 0 ? void 0 : phone.id, 255),
                page_id: normalizedPageId,
                page_access_token: MetaController.normalizeNonEmptyString(pageAccessToken, 255),
                instagram_id: MetaController.normalizeNonEmptyString(instagram === null || instagram === void 0 ? void 0 : instagram.id, 255),
                access_token: token,
                system_user_token: MetaController.normalizeNonEmptyString(systemUserToken) || null,
                waba_subscribed: wabaSubscribed,
                phone_registered: phoneRegistered,
                status: 1,
                channel_members: channelMembers || null,
            };
            if (normalizedBusinessId && normalizedPageId) {
                const existingIntegration = yield OmniChannel_1.default.findOne({
                    where: {
                        business_id: normalizedBusinessId,
                        page_id: normalizedPageId,
                    },
                });
                if (existingIntegration) {
                    const mergedChannelMembers = yield MetaController.buildChannelMembers(authUser, existingIntegration.channel_members);
                    yield existingIntegration.update(Object.assign(Object.assign({}, integrationPayload), { channel_members: mergedChannelMembers || null }));
                    return existingIntegration;
                }
            }
            return OmniChannel_1.default.create(integrationPayload);
        });
    }
    // ─── OAuth Start ───────────────────────────────────────
    static startFacebookAuth(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "TENANT_ID";
            const channel = (typeof req.query.channel === "string" ? req.query.channel.trim().toLowerCase() : "whatsapp");
            const websiteUuid = typeof req.query.website_uuid === "string" ? req.query.website_uuid : null;
            const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(tenantId === "TENANT_ID" ? null : tenantId, websiteUuid);
            const configId = runtimeMetaConfig.configIds[channel];
            if (!configId) {
                return MetaController.sendErrorStatic(res, `No config for channel "${channel}".`, null, 422);
            }
            const redirectUri = yield MetaController.resolveRedirectUri(req, tenantId);
            const state = Buffer.from(JSON.stringify({ tenantId, redirectUri, channel }), "utf8").toString("base64url");
            const authUrl = new URL(`https://www.facebook.com/${runtimeMetaConfig.oauthVersion}/dialog/oauth`);
            authUrl.searchParams.set("client_id", runtimeMetaConfig.appId);
            authUrl.searchParams.set("redirect_uri", redirectUri);
            authUrl.searchParams.set("response_type", "code");
            authUrl.searchParams.set("state", state);
            authUrl.searchParams.set("config_id", configId);
            return MetaController.sendSuccessStatic(res, "Success", {
                url: authUrl.toString(),
            });
            // return res.redirect(authUrl.toString());
        });
    }
    // ─── OAuth Callback ────────────────────────────────────
    static facebookCallback(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                if (typeof req.query.error === "string") {
                    const oauthError = typeof req.query.error_description === "string"
                        ? req.query.error_description
                        : req.query.error;
                    return MetaController.sendErrorStatic(res, `${oauthError}".`, null, 422);
                }
                const code = typeof req.query.code === "string" ? req.query.code : "";
                if (!code)
                    return res.status(422).send("Missing OAuth code");
                const statePayload = MetaController.decodeState(req.query.state);
                const tenantId = (statePayload === null || statePayload === void 0 ? void 0 : statePayload.tenantId) || (typeof req.query.tenantId === "string" ? req.query.tenantId : null) || "TENANT_ID";
                const redirectUri = (statePayload === null || statePayload === void 0 ? void 0 : statePayload.redirectUri) || (yield MetaController.resolveRedirectUri(req, tenantId));
                const channel = (statePayload === null || statePayload === void 0 ? void 0 : statePayload.channel) || "whatsapp";
                const authReq = req;
                const integration = yield MetaController.connectWithCode(code, tenantId, redirectUri, channel, (_a = authReq.auth) === null || _a === void 0 ? void 0 : _a.uuid, authReq.auth);
                const result = {
                    channel,
                    tenantId,
                    businessId: integration.business_id,
                    wabaId: integration.waba_id,
                    phoneNumberId: integration.phone_number_id,
                    pageId: integration.page_id,
                    instagramId: integration.instagram_id,
                    wabaSubscribed: Boolean(integration.waba_subscribed),
                    phoneRegistered: Boolean(integration.phone_registered),
                    hasSystemUserToken: !!integration.system_user_token,
                };
                return MetaController.sendSuccessStatic(res, "Success", {
                    tenantId,
                    channel,
                });
            }
            catch (error) {
                console.error("[MetaController] Callback error:", error);
                const message = error instanceof Error ? error.message : "Meta connection failed";
                return MetaController.sendErrorStatic(res, `${message}".`, null, 422);
            }
        });
    }
    static updateOmniChannelStatus(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { uuid, status } = req.body;
                const normalizedUuid = MetaController.normalizeNonEmptyString(uuid, 36);
                const authCompanyUuid = MetaController.normalizeNonEmptyString((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid, 36);
                if (!normalizedUuid) {
                    return res.status(422).json({
                        success: false,
                        message: "uuid is required",
                    });
                }
                const whereClause = { uuid: normalizedUuid };
                if (authCompanyUuid) {
                    whereClause.company_uuid = authCompanyUuid;
                }
                const integration = yield OmniChannel_1.default.findOne({
                    where: whereClause,
                });
                if (!integration) {
                    return res.status(404).json({
                        success: false,
                        message: "Omni channel not found",
                    });
                }
                yield integration.update({ status: status });
                return res.json({
                    success: true,
                    data: {
                        uuid: integration.uuid,
                        status: integration.status,
                    },
                });
            }
            catch (error) {
                console.error("[MetaController] updateOmniChannelStatus error:", error);
                return res.status(500).json({
                    success: false,
                    message: "Failed to update omni channel status",
                });
            }
        });
    }
    static getWhatsAppMessageTemplates(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            try {
                const companyUuid = MetaController.normalizeNonEmptyString((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid, 36);
                const whatsAppTemplateId = MetaController.normalizeNonEmptyString((_b = req.body) === null || _b === void 0 ? void 0 : _b.whats_app_template_id, 255);
                const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(companyUuid, ((_c = req.auth) === null || _c === void 0 ? void 0 : _c.website_uuid) || null);
                const integration = yield OmniChannel_1.default.findOne({
                    where: {
                        company_uuid: companyUuid,
                        type: "whatsapp",
                        status: 1,
                    },
                    attributes: ["access_token"],
                    order: [["updated_at", "DESC"]],
                });
                const token = String(runtimeMetaConfig.systemToken || (integration === null || integration === void 0 ? void 0 : integration.access_token) || "").trim();
                if (!companyUuid || !whatsAppTemplateId || !integration || !token) {
                    return res.status(422).json({
                        success: false,
                        message: "whats_app_template_id or active WhatsApp integration access token not found.",
                    });
                }
                const templates = yield MetaService_1.MetaService.getWhatsAppMessageTemplates(whatsAppTemplateId, token, runtimeMetaConfig);
                return res.json({ success: true, data: templates });
            }
            catch (error) {
                const status = Number(((_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.status) || (error === null || error === void 0 ? void 0 : error.status) || 500);
                return res.status(status).json({
                    success: false,
                    message: ((_g = (_f = (_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.error) === null || _g === void 0 ? void 0 : _g.message) || (error === null || error === void 0 ? void 0 : error.message) || "Failed to fetch WhatsApp message templates.",
                });
            }
        });
    }
    static deleteOmniChannel(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const normalizedUuid = MetaController.normalizeNonEmptyString((_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid, 36);
                const authCompanyUuid = MetaController.normalizeNonEmptyString((_b = req.auth) === null || _b === void 0 ? void 0 : _b.company_uuid, 36);
                const whereClause = { uuid: normalizedUuid };
                if (authCompanyUuid) {
                    whereClause.company_uuid = authCompanyUuid;
                }
                const deletedCount = yield OmniChannel_1.default.destroy({
                    where: whereClause,
                });
                if (!deletedCount) {
                    return res.status(422).json({
                        success: false,
                        message: "Omni channel not found",
                    });
                }
                return res.json({
                    success: true,
                    message: "Omni channel deleted successfully",
                    data: {
                        uuid: normalizedUuid,
                    },
                });
            }
            catch (error) {
                console.error("🚀 ~ MetaController ~ deleteOmniChannel ~ error:", error);
                return res.status(500).json({
                    success: false,
                    message: "Failed to delete omni channel",
                });
            }
        });
    }
    // ─── API Connect (POST) ────────────────────────────────
    static connect(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const { code, tenantId, redirectUri, channel } = req.body;
                const normalizedCode = typeof code === "string" ? code.trim() : "";
                const authTenantId = typeof ((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) === "string" ? req.auth.company_uuid.trim() : "";
                const resolvedTenantId = (typeof tenantId === "string" ? tenantId.trim() : "") || authTenantId;
                const requestedChannel = typeof channel === "string" ? channel.trim().toLowerCase() : "";
                const resolvedChannel = (requestedChannel === "instagram" ||
                    requestedChannel === "messenger" ||
                    requestedChannel === "whatsapp")
                    ? requestedChannel
                    : undefined;
                if (!normalizedCode || !resolvedTenantId) {
                    return res.status(422).json({
                        success: false,
                        message: "code and tenantId are required",
                    });
                }
                const resolvedRedirectUri = (typeof redirectUri === "string" ? redirectUri.trim() : "") ||
                    (yield MetaController.resolveRedirectUri(req, resolvedTenantId));
                const integration = yield MetaController.connectWithCode(normalizedCode, resolvedTenantId, resolvedRedirectUri, resolvedChannel, (_b = req.auth) === null || _b === void 0 ? void 0 : _b.uuid, req.auth);
                return res.json({
                    success: true,
                    data: MetaController.toIntegrationResponse(integration),
                });
            }
            catch (error) {
                console.error("[MetaController] Connect error:", error);
                return res.status(500).json({
                    success: false,
                    message: error instanceof Error ? error.message : "Meta connection failed",
                });
            }
        });
    }
    // ─── System User Token (standalone endpoint) ───────────
    static generateSystemToken(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const { adminToken, scopes, expiring } = req.body;
                const authRequest = req;
                const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(((_a = authRequest.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || null, ((_b = authRequest.auth) === null || _b === void 0 ? void 0 : _b.website_uuid) || null);
                if (!adminToken) {
                    return res.status(422).json({
                        success: false,
                        message: "adminToken is required (admin user or admin system user token)",
                    });
                }
                if (!runtimeMetaConfig.systemUserId) {
                    return res.status(422).json({
                        success: false,
                        message: "system_user_id is not configured.",
                    });
                }
                // Install app first
                yield MetaService_1.MetaService.installAppOnSystemUser(adminToken, runtimeMetaConfig);
                // Generate token
                const defaultScopes = [
                    "business_management",
                    "instagram_basic",
                    "instagram_manage_comments",
                    "instagram_manage_insights",
                    "instagram_manage_messages",
                    "instagram_content_publish",
                    "pages_show_list",
                    "pages_read_engagement",
                    "pages_messaging",
                    "whatsapp_business_management",
                    "whatsapp_business_messaging",
                ];
                const token = yield MetaService_1.MetaService.generateSystemUserToken(adminToken, scopes || defaultScopes, expiring === true, runtimeMetaConfig);
                return res.json({
                    success: true,
                    access_token: token,
                    type: expiring ? "expiring_60_days" : "non_expiring",
                    system_user_id: runtimeMetaConfig.systemUserId,
                });
            }
            catch (error) {
                console.error("[MetaController] generateSystemToken error:", error);
                return res.status(500).json({
                    success: false,
                    message: ((_e = (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.message) || error.message,
                });
            }
        });
    }
    // ─── Refresh System User Token ─────────────────────────
    static refreshSystemToken(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const { systemUserToken } = req.body;
                const authRequest = req;
                if (!systemUserToken) {
                    return res.status(422).json({
                        success: false,
                        message: "systemUserToken is required",
                    });
                }
                const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(((_a = authRequest.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || null, ((_b = authRequest.auth) === null || _b === void 0 ? void 0 : _b.website_uuid) || null);
                const newToken = yield MetaService_1.MetaService.refreshSystemUserToken(systemUserToken, runtimeMetaConfig);
                return res.json({ success: true, access_token: newToken });
            }
            catch (error) {
                return res.status(500).json({
                    success: false,
                    message: ((_e = (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.message) || error.message,
                });
            }
        });
    }
}
MetaController.FACEBOOK_CALLBACK_PATH = "/omni-channel-connect";
exports.default = MetaController;
