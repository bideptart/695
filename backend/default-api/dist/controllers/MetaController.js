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
const MetaOnboardingService_1 = require("../services/MetaOnboardingService");
const OmniChannel_1 = __importDefault(require("../models/OmniChannel"));
const BaseController_1 = __importDefault(require("./BaseController"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const User_1 = __importDefault(require("../models/User"));
const Company_1 = __importDefault(require("../models/Company"));
const sequelize_1 = require("sequelize");
class MetaController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    static createError(message, status) {
        const error = new Error(message);
        error.status = status;
        return error;
    }
    static sendMetaError(res, error, fallbackMessage) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
        const metaError = (_e = (_c = (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.error) !== null && _c !== void 0 ? _c : (_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.data) !== null && _e !== void 0 ? _e : error === null || error === void 0 ? void 0 : error.data;
        const message = (_g = (_f = metaError === null || metaError === void 0 ? void 0 : metaError.message) !== null && _f !== void 0 ? _f : error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : fallbackMessage;
        console.error("[MetaController] Meta error:", MetaController.redactForLog({ message, error: metaError }));
        return res.status((_k = (_j = (_h = error === null || error === void 0 ? void 0 : error.response) === null || _h === void 0 ? void 0 : _h.status) !== null && _j !== void 0 ? _j : error === null || error === void 0 ? void 0 : error.status) !== null && _k !== void 0 ? _k : 500).json({
            success: false,
            message,
            error: metaError !== null && metaError !== void 0 ? metaError : { message },
        });
    }
    static redactForLog(value, key = "") {
        if (/(access[_-]?token|token|secret|authorization|password|pin)/i.test(key)) {
            return "[REDACTED]";
        }
        if (Array.isArray(value)) {
            return value.map((item) => MetaController.redactForLog(item));
        }
        if (value && typeof value === "object") {
            return Object.fromEntries(Object.entries(value).map(([entryKey, entryValue]) => [
                entryKey,
                MetaController.redactForLog(entryValue, entryKey),
            ]));
        }
        return value;
    }
    static normalizeAccessToken(value) {
        if (typeof value !== "string")
            return "";
        const normalized = value.trim().replace(/^Bearer\s+/i, "").trim();
        if (!normalized ||
            normalized.toLowerCase() === "undefined" ||
            normalized.toLowerCase() === "null") {
            return "";
        }
        return normalized;
    }
    static normalizeChannel(value) {
        const channel = typeof value === "string" ? value.trim().toLowerCase() : "whatsapp";
        if (channel !== "instagram" &&
            channel !== "messenger" &&
            channel !== "whatsapp") {
            throw MetaController.createError("channel must be one of instagram, messenger, or whatsapp", 422);
        }
        return channel;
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
        const omniNumber = candidates.find(Boolean) || "meta_channel";
        return omniNumber.replace(/[\s-]+/g, "");
    }
    static findInstagramIntegration(tenantId, integrationId) {
        return __awaiter(this, void 0, void 0, function* () {
            const where = {
                type: "instagram",
            };
            if (tenantId)
                where.tenant_uuid = tenantId;
            if (integrationId) {
                where.uuid = integrationId;
            }
            else {
                where[sequelize_1.Op.and] = [
                    { instagram_id: { [sequelize_1.Op.ne]: null } },
                    { instagram_id: { [sequelize_1.Op.ne]: "" } },
                ];
            }
            return OmniChannel_1.default.findOne({
                where,
                order: [["updated_at", "DESC"]],
            });
        });
    }
    static resolveInstagramMessagingCredentials(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const integrationId = MetaController.normalizeNonEmptyString(payload.integrationId, 36) || "";
            const tenantId = MetaController.normalizeNonEmptyString(payload.tenantId, 36) || "";
            const instagramId = MetaController.normalizeNonEmptyString(payload.instagramId, 255) || "";
            const accessToken = MetaController.normalizeAccessToken(payload.accessToken);
            const systemUserToken = MetaController.normalizeAccessToken(payload.systemUserToken);
            if (instagramId && (systemUserToken || accessToken)) {
                return { accessToken: systemUserToken || accessToken, instagramId };
            }
            if (accessToken) {
                return { accessToken, instagramId: instagramId || undefined };
            }
            if (systemUserToken) {
                throw MetaController.createError("instagramId is required when using systemUserToken directly.", 422);
            }
            const integration = yield MetaController.findInstagramIntegration(tenantId || undefined, integrationId || undefined);
            if (!integration) {
                throw MetaController.createError("No Instagram integration found for the provided tenantId/integrationId.", 404);
            }
            const resolvedInstagramId = instagramId || integration.instagram_id || undefined;
            const resolvedAccessToken = integration.system_user_token || integration.access_token || "";
            if (!resolvedAccessToken) {
                throw MetaController.createError("No Instagram access token is stored for this integration.", 422);
            }
            if (!resolvedInstagramId && integration.system_user_token) {
                throw MetaController.createError("No Instagram account ID is stored for this integration.", 422);
            }
            return {
                accessToken: resolvedAccessToken,
                instagramId: resolvedInstagramId,
            };
        });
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
    static buildChannelMembers(companyUuidFallback, authUser, existingMembers) {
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
            const companyUuid = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.company_uuid, 36) ||
                MetaController.normalizeNonEmptyString(companyUuidFallback, 36);
            let domain = MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.domain, 255) || "";
            const role = (MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.role, 30) || "").toUpperCase();
            if (!domain && companyUuid) {
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["db_name"],
                });
                const databaseName = MetaController.normalizeNonEmptyString(company === null || company === void 0 ? void 0 : company.db_name, 255);
                if (databaseName) {
                    domain = databaseName
                        .replace(/^mcm_/, "")
                        .concat(process.env.DOMAIN_SUFFIX || "")
                        .replace("@", ".");
                }
            }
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
    static saveIntegrationResource(resource, runtimeMetaConfig, createdBy, authUser) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const tenantId = MetaController.normalizeNonEmptyString(resource.tenantId, 36) ||
                resource.tenantId.trim();
            const resourceWhere = {
                tenant_uuid: tenantId,
                type: resource.channel,
            };
            if (resource.channel === "instagram") {
                resourceWhere.instagram_id = resource.instagramId;
            }
            else if (resource.channel === "messenger") {
                resourceWhere.page_id = resource.pageId;
            }
            else {
                resourceWhere.phone_number_id = resource.phoneNumberId;
            }
            const existingIntegration = yield OmniChannel_1.default.findOne({
                where: resourceWhere,
            });
            const channelMembers = yield MetaController.buildChannelMembers(tenantId, authUser, existingIntegration === null || existingIntegration === void 0 ? void 0 : existingIntegration.channel_members);
            const resolvedMemberUserUuid = ((_a = channelMembers === null || channelMembers === void 0 ? void 0 : channelMembers.find((member) => member.companyUuid === tenantId)) === null || _a === void 0 ? void 0 : _a.userUuid) || ((_b = channelMembers === null || channelMembers === void 0 ? void 0 : channelMembers[0]) === null || _b === void 0 ? void 0 : _b.userUuid);
            const existingUserUuid = MetaController.normalizeNonEmptyString(existingIntegration === null || existingIntegration === void 0 ? void 0 : existingIntegration.user_uuid, 36);
            const existingCreatedBy = MetaController.normalizeNonEmptyString(existingIntegration === null || existingIntegration === void 0 ? void 0 : existingIntegration.created_by, 36);
            const resolvedCreatedBy = MetaController.normalizeNonEmptyString(createdBy, 36) ||
                MetaController.normalizeNonEmptyString(authUser === null || authUser === void 0 ? void 0 : authUser.uuid, 36) ||
                MetaController.normalizeNonEmptyString(resolvedMemberUserUuid, 36) ||
                (existingUserUuid !== tenantId ? existingUserUuid : null) ||
                (existingCreatedBy !== tenantId ? existingCreatedBy : null) ||
                "SYSTEM";
            const omniNumber = MetaController.buildOmniNumber(resource.channel, tenantId, {
                display_phone_number: resource.displayPhoneNumber,
                verified_name: resource.verifiedName,
                id: resource.phoneNumberId,
            }, { id: resource.instagramId }, { id: resource.pageId });
            const integrationPayload = {
                tenant_uuid: tenantId,
                company_uuid: tenantId,
                site_uuid: (authUser === null || authUser === void 0 ? void 0 : authUser.site_uuid) || null,
                user_uuid: resolvedCreatedBy,
                created_by: resolvedCreatedBy,
                name: MetaController.normalizeNonEmptyString(resource.pageName || `${resource.channel} meta integration`, 100),
                username: MetaController.normalizeNonEmptyString(resource.channel === "messenger"
                    ? `https://www.facebook.com/profile.php?id=${omniNumber}`
                    : resource.username || resource.verifiedName, 100),
                omni_number: omniNumber,
                type: resource.channel,
                channel: resource.channel,
                number_app_id: MetaController.normalizeNonEmptyString(runtimeMetaConfig.appId, 100),
                token: MetaController.normalizeNonEmptyString(resource.channel === "whatsapp"
                    ? resource.accessToken
                    : resource.pageAccessToken, 500),
                business_id: MetaController.normalizeNonEmptyString(resource.businessId, 255),
                waba_id: MetaController.normalizeNonEmptyString(resource.wabaId, 255),
                phone_number_id: MetaController.normalizeNonEmptyString(resource.phoneNumberId, 255),
                page_id: MetaController.normalizeNonEmptyString(resource.pageId, 255),
                page_name: MetaController.normalizeNonEmptyString(resource.pageName, 255),
                page_access_token: MetaController.normalizeNonEmptyString(resource.pageAccessToken, 255),
                instagram_id: MetaController.normalizeNonEmptyString(resource.instagramId, 255),
                phone_number: MetaController.normalizeNonEmptyString(resource.phoneNumber, 100),
                display_phone_number: MetaController.normalizeNonEmptyString(resource.displayPhoneNumber, 100),
                verified_name: MetaController.normalizeNonEmptyString(resource.verifiedName, 255),
                access_token: resource.accessToken,
                system_user_token: MetaController.normalizeNonEmptyString(resource.systemUserToken) || null,
                waba_subscribed: resource.wabaSubscribed,
                phone_registered: resource.phoneRegistered,
                subscribed: resource.subscribed,
                permissions: resource.permissions,
                phone_register_status: resource.phoneRegisterStatus,
                status: resource.phoneRegisterStatus === "ACTIVE" ? 1 : 0,
                error_code: MetaController.normalizeNonEmptyString(resource.errorCode, 100),
                error_message: resource.errorMessage,
                channel_members: channelMembers || null,
            };
            if (existingIntegration) {
                yield existingIntegration.update(integrationPayload);
                return existingIntegration;
            }
            return OmniChannel_1.default.create(integrationPayload);
        });
    }
    static connectWithCode(code_1, tenantId_1, redirectUri_1) {
        return __awaiter(this, arguments, void 0, function* (code, tenantId, redirectUri, channel = "whatsapp", createdBy, authUser, requestedWebsiteUuid) {
            const normalizedTenantId = MetaController.normalizeNonEmptyString(tenantId, 36) || tenantId.trim();
            if (!normalizedTenantId) {
                throw MetaController.createError("tenantId is required", 422);
            }
            const websiteUuid = MetaController.normalizeNonEmptyString(requestedWebsiteUuid || (authUser === null || authUser === void 0 ? void 0 : authUser.website_uuid), 36);
            const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(normalizedTenantId, websiteUuid);
            return MetaOnboardingService_1.MetaOnboardingService.connect(code, normalizedTenantId, redirectUri, channel, runtimeMetaConfig, (resource) => __awaiter(this, void 0, void 0, function* () {
                yield MetaController.saveIntegrationResource(resource, runtimeMetaConfig, createdBy, authUser);
            }));
        });
    }
    // ─── OAuth Start ───────────────────────────────────────
    static startFacebookAuth(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "TENANT_ID";
                const channel = MetaController.normalizeChannel(req.query.channel);
                const websiteUuid = typeof req.query.website_uuid === "string" ? req.query.website_uuid : null;
                const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(tenantId === "TENANT_ID" ? null : tenantId, websiteUuid);
                const configId = runtimeMetaConfig.configIds[channel];
                if (!configId) {
                    throw MetaController.createError(`No config for channel "${channel}".`, 422);
                }
                const redirectUri = yield MetaController.resolveRedirectUri(req, tenantId);
                const state = Buffer.from(JSON.stringify({ tenantId, redirectUri, channel, websiteUuid }), "utf8").toString("base64url");
                const authUrl = new URL(`https://www.facebook.com/${runtimeMetaConfig.oauthVersion}/dialog/oauth`);
                authUrl.searchParams.set("client_id", runtimeMetaConfig.appId);
                authUrl.searchParams.set("redirect_uri", redirectUri);
                authUrl.searchParams.set("response_type", "code");
                authUrl.searchParams.set("state", state);
                authUrl.searchParams.set("config_id", configId);
                return MetaController.sendSuccessStatic(res, "Success", {
                    url: authUrl.toString(),
                });
            }
            catch (error) {
                return MetaController.sendMetaError(res, error, "Facebook auth start failed");
            }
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
                const channel = MetaController.normalizeChannel(statePayload === null || statePayload === void 0 ? void 0 : statePayload.channel);
                const authReq = req;
                const result = yield MetaController.connectWithCode(code, tenantId, redirectUri, channel, (_a = authReq.auth) === null || _a === void 0 ? void 0 : _a.uuid, authReq.auth, statePayload === null || statePayload === void 0 ? void 0 : statePayload.websiteUuid);
                return MetaController.sendSuccessStatic(res, "Success", result);
            }
            catch (error) {
                console.error("[MetaController] Callback error:", MetaController.redactForLog({
                    message: error instanceof Error ? error.message : "Meta connection failed",
                }));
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
                yield integration.update({ status });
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
                const resolvedChannel = MetaController.normalizeChannel(channel);
                if (!normalizedCode || !resolvedTenantId) {
                    return res.status(422).json({
                        success: false,
                        message: "code and tenantId are required",
                    });
                }
                const resolvedRedirectUri = (typeof redirectUri === "string" ? redirectUri.trim() : "") ||
                    (yield MetaController.resolveRedirectUri(req, resolvedTenantId));
                const result = yield MetaController.connectWithCode(normalizedCode, resolvedTenantId, resolvedRedirectUri, resolvedChannel, (_b = req.auth) === null || _b === void 0 ? void 0 : _b.uuid, req.auth);
                return res.json({
                    success: true,
                    data: result,
                });
            }
            catch (error) {
                return MetaController.sendMetaError(res, error, "Meta connection failed");
            }
        });
    }
    static sendInstagramMessage(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            try {
                const body = Object.assign({}, req.body);
                const authTenantId = MetaController.normalizeNonEmptyString((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid, 36);
                if (authTenantId)
                    body.tenantId = authTenantId;
                const recipientId = MetaController.normalizeNonEmptyString(body.recipientId, 255) || "";
                const message = MetaController.normalizeNonEmptyString(body.message) || "";
                const tag = MetaController.normalizeNonEmptyString(body.tag, 100) || undefined;
                if (!recipientId || !message) {
                    return res.status(422).json({
                        success: false,
                        message: "recipientId and message are required",
                    });
                }
                const credentials = yield MetaController.resolveInstagramMessagingCredentials(body);
                const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(authTenantId, ((_b = req.auth) === null || _b === void 0 ? void 0 : _b.website_uuid) || null);
                const response = yield MetaService_1.MetaService.sendInstagramTextMessage({
                    accessToken: credentials.accessToken,
                    instagramId: credentials.instagramId,
                    recipientId,
                    text: message,
                    tag,
                }, runtimeMetaConfig);
                return res.json({ success: true, data: response });
            }
            catch (error) {
                console.error("[MetaController] sendInstagramMessage error:", MetaController.redactForLog({
                    message: ((_e = (_d = (_c = error === null || error === void 0 ? void 0 : error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.message) || (error === null || error === void 0 ? void 0 : error.message),
                }));
                const responseStatus = (error === null || error === void 0 ? void 0 : error.status) || ((_f = error === null || error === void 0 ? void 0 : error.response) === null || _f === void 0 ? void 0 : _f.status) || 500;
                return res.status(responseStatus).json({
                    success: false,
                    message: ((_j = (_h = (_g = error === null || error === void 0 ? void 0 : error.response) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.error) === null || _j === void 0 ? void 0 : _j.message) ||
                        (error === null || error === void 0 ? void 0 : error.message) ||
                        "Instagram message send failed",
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
