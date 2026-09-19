import { IAuth } from "../interfaces/IRequest";
import User from "../models/User";
import CompanyPolicyService from "./CompanyPolicyService";
import SitePolicyService from "./SitePolicyService";
import { resolveSettingsHierarchy } from "./settingsHierarchy";
import { policyFieldsForResponse } from "./policyResponse";

const parseSettings = (value: any): any => {
    if (typeof value !== "string") return value && typeof value === "object" ? value : {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
};

export default class SettingsHierarchyService {
    static resolveForUser = async (auth: IAuth, userUuid: string) => {
        const user: any = await User.findOne({
            where: { uuid: userUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "company_uuid", "site_uuid", "settings"],
            raw: true,
        });
        if (!user) return null;

        const [company, office] = await Promise.all([
            CompanyPolicyService.readPolicy(auth),
            SitePolicyService.effective(auth.company_uuid, user.site_uuid),
        ]);
        const resolved = resolveSettingsHierarchy(
            company.source === "none" ? null : company.settings,
            office.source === "none" ? null : office.settings,
            parseSettings(user.settings),
        );

        return {
            user_uuid: String(user.uuid),
            company_uuid: String(user.company_uuid),
            site_uuid: user.site_uuid ? String(user.site_uuid) : null,
            policy_registry_version: resolved.registry_version,
            precedence: resolved.precedence,
            company_policy_source: company.source,
            office_policy_source: office.source,
            office_policy_versions: office.versions,
            fields: policyFieldsForResponse(resolved),
        };
    };
}
