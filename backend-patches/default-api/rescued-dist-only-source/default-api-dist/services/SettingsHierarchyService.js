"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
const User_1 = __importDefault(require("../models/User"));
const CompanyPolicyService_1 = __importDefault(require("./CompanyPolicyService"));
const SitePolicyService_1 = __importDefault(require("./SitePolicyService"));
const settingsHierarchy_1 = require("./settingsHierarchy");
const policyResponse_1 = require("./policyResponse");
const parseSettings = (value) => {
    if (typeof value !== "string")
        return value && typeof value === "object" ? value : {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" ? parsed : {};
    }
    catch {
        return {};
    }
};
class SettingsHierarchyService {
}
_a = SettingsHierarchyService;
SettingsHierarchyService.resolveForUser = async (auth, userUuid) => {
    const user = await User_1.default.findOne({
        where: { uuid: userUuid, company_uuid: auth.company_uuid },
        attributes: ["uuid", "company_uuid", "site_uuid", "settings"],
        raw: true,
    });
    if (!user)
        return null;
    const [company, office] = await Promise.all([
        CompanyPolicyService_1.default.readPolicy(auth),
        SitePolicyService_1.default.effective(auth.company_uuid, user.site_uuid),
    ]);
    const resolved = (0, settingsHierarchy_1.resolveSettingsHierarchy)(company.source === "none" ? null : company.settings, office.source === "none" ? null : office.settings, parseSettings(user.settings));
    return {
        user_uuid: String(user.uuid),
        company_uuid: String(user.company_uuid),
        site_uuid: user.site_uuid ? String(user.site_uuid) : null,
        policy_registry_version: resolved.registry_version,
        precedence: resolved.precedence,
        company_policy_source: company.source,
        office_policy_source: office.source,
        office_policy_versions: office.versions,
        fields: (0, policyResponse_1.policyFieldsForResponse)(resolved),
    };
};
exports.default = SettingsHierarchyService;
