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
exports.getMetaConfig = exports.metaConfig = void 0;
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const trimValue = (value) => String(value !== null && value !== void 0 ? value : "").trim();
const resolveGraphVersion = (graphUrl, oauthVersion) => {
    const configuredVersion = trimValue(oauthVersion);
    if (configuredVersion)
        return configuredVersion;
    const versionMatch = trimValue(graphUrl).match(/\/(v\d+\.\d+)(?:\/|$)/);
    return (versionMatch === null || versionMatch === void 0 ? void 0 : versionMatch[1]) || "v22.0";
};
const buildMetaConfig = (source) => {
    var _a, _b, _c;
    const appId = trimValue(source === null || source === void 0 ? void 0 : source.appId);
    const appSecret = trimValue(source === null || source === void 0 ? void 0 : source.appSecret);
    const graphUrl = trimValue(source === null || source === void 0 ? void 0 : source.graphUrl);
    const webhookVerifyToken = trimValue(source === null || source === void 0 ? void 0 : source.webhookVerifyToken);
    const oauthVersionInput = trimValue(source === null || source === void 0 ? void 0 : source.oauthVersion);
    const graphVersion = resolveGraphVersion(graphUrl, oauthVersionInput);
    const oauthVersion = oauthVersionInput || graphVersion;
    const businessId = trimValue(source === null || source === void 0 ? void 0 : source.businessId);
    const configIds = {
        whatsapp: trimValue((_a = source === null || source === void 0 ? void 0 : source.configIds) === null || _a === void 0 ? void 0 : _a.whatsapp),
        instagram: trimValue((_b = source === null || source === void 0 ? void 0 : source.configIds) === null || _b === void 0 ? void 0 : _b.instagram),
        messenger: trimValue((_c = source === null || source === void 0 ? void 0 : source.configIds) === null || _c === void 0 ? void 0 : _c.messenger),
    };
    return {
        appId,
        appSecret,
        graphUrl,
        webhookVerifyToken,
        oauthVersion,
        graphVersion,
        instagramGraphUrl: trimValue(source === null || source === void 0 ? void 0 : source.instagramGraphUrl) || `https://graph.instagram.com/${graphVersion}`,
        businessId,
        systemUserId: trimValue(source === null || source === void 0 ? void 0 : source.systemUserId),
        systemToken: trimValue(source === null || source === void 0 ? void 0 : source.systemToken),
        configIds,
    };
};
exports.metaConfig = buildMetaConfig();
const getMetaConfig = (...args_1) => __awaiter(void 0, [...args_1], void 0, function* (company_uuid = null, website_uuid = null) {
    const normalizedCompanyUuid = trimValue(company_uuid);
    const normalizedWebsiteUuid = trimValue(website_uuid);
    if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
        return exports.metaConfig;
    }
    const omniDetails = yield CommonHelper_1.default.getOmniDetails(normalizedCompanyUuid || null, normalizedWebsiteUuid || null);
    if (!omniDetails) {
        return exports.metaConfig;
    }
    return buildMetaConfig({
        appId: omniDetails.meta_app_id,
        appSecret: omniDetails.meta_app_secret,
        graphUrl: omniDetails.meta_graph_url,
        webhookVerifyToken: omniDetails.webhook_verify_token,
        oauthVersion: omniDetails.meta_oauth_version,
        businessId: omniDetails.meta_business_id,
        systemToken: omniDetails.system_token,
        configIds: {
            whatsapp: omniDetails.meta_config_id_whatsapp,
            instagram: omniDetails.meta_config_id_instagram,
            messenger: omniDetails.meta_config_id_messenger,
        },
    });
});
exports.getMetaConfig = getMetaConfig;
