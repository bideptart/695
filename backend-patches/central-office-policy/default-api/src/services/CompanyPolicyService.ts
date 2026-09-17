/* The company's rules, as seen from the user create and update paths.
 *
 * The `users` table lives in the main database, so seeding a new person and refusing
 * a locked change both happen here in default-api. The rules themselves live in the
 * company's own database (`company_settings`, falling back to the old "Company
 * Default" template row), which tenant-api owns. Rather than have two services read
 * the same tenant table - the `tenantDb()` helper here opens a fresh connection pool
 * on every call, which would leak on a per-request path - this asks tenant-api for
 * the folded record through the existing proxy channel and keeps it for half a
 * minute.
 *
 * FAILS OPEN, ON PURPOSE
 *
 * If tenant-api cannot answer, this returns "no rules": nothing is seeded and
 * nothing is refused. That is exactly what the platform did before this existed, and
 * the alternative - every settings save on every phone failing whenever tenant-api
 * hiccups - is worse than a lock that is briefly unenforced. The failure is logged so
 * it is not invisible.
 */

import { IAuth } from "@/interfaces/IRequest";
import { TenantApiService } from "@/services/TenantApiService";
import {
    PolicyField,
    applyCompanyRules,
    lockedFieldViolations,
} from "@/helpers/companyRuleFlags";
import { internationalRuleForNewUser } from "@/lib/companySection";
import SitePolicyService from "@/services/SitePolicyService";

export interface CompanyPolicy {
    source: "company_settings" | "user_template" | "none";
    settings: any;
    greetings: any;
}

const NONE: CompanyPolicy = { source: "none", settings: null, greetings: null };

const parseJson = (value: any): any => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value ?? null;
};

/**
 * Company > Policies > "International calling: default for new users".
 *
 * Applied after the rule flags, and only when the caller sent nothing for this
 * person's `international_calling` - an admin who chose for the person on the
 * add form is not overruled by the company default. The website used to claim it
 * did this in the browser; it never did, and the server is where every add path
 * meets, so it is done here. A company with no choice seeds nothing, which
 * leaves the person following the company rule exactly as before.
 */
export const seedInternationalCalling = (
    result: { settings: any; applied: PolicyField[] },
    companySettings: any,
    explicit?: any,
): { settings: any; applied: PolicyField[] } => {
    const sent = explicit && typeof explicit === "object" ? explicit.international_calling : undefined;
    if (sent !== undefined) return result;
    const settings = parseJson(companySettings);
    const policies = settings && typeof settings === "object" ? parseJson(settings.company_policies) : null;
    const block = internationalRuleForNewUser(policies);
    if (!block) return result;
    return { ...result, settings: { ...(result.settings || {}), international_calling: block } };
};

const TTL_MS = 30 * 1000;
const cache: { [dbName: string]: { value: CompanyPolicy; expiresAt: number } } = {};

export const invalidateCompanyPolicy = (dbName?: string): void => {
    if (dbName) {
        delete cache[dbName];
        return;
    }
    Object.keys(cache).forEach((key) => delete cache[key]);
};

export default class CompanyPolicyService {
    static readPolicy = async (auth: IAuth | undefined): Promise<CompanyPolicy> => {
        const dbName = String(auth?.db_name || "").trim();
        if (!dbName) return NONE;

        const cached = cache[dbName];
        const now = Date.now();
        if (cached && cached.expiresAt > now) return cached.value;

        try {
            const response = await TenantApiService.callTenantApi(
                dbName,
                "user/company-settings/policy",
                "POST",
                {},
                auth,
            );
            const result = response?.data?.data?.result;
            const value: CompanyPolicy =
                result && result.source && result.source !== "none"
                    ? { source: result.source, settings: result.settings ?? null, greetings: result.greetings ?? null }
                    : NONE;
            cache[dbName] = { value, expiresAt: now + TTL_MS };
            return value;
        } catch (error: any) {
            console.error(
                `companyPolicy: could not read the company rules for ${dbName}; treating as no rules.`,
                error?.message || error,
            );
            return NONE;
        }
    };

    /**
     * A new person's settings: the generated defaults, with every company value whose
     * rule says `apply` written over them, and anything the caller sent for the
     * person explicitly written over that.
     */
    static seedNewUserSettings = async (
        auth: IAuth | undefined,
        defaults: any,
        explicit?: any,
        siteUuid?: string | null,
    ): Promise<{ settings: any; applied: PolicyField[] }> => {
        const policy = await CompanyPolicyService.readPolicy(auth);
        /* Company applies first, then office, then the explicit person values.
           This is the one creation path where all three layers meet. Admin
           choices remain last, matching the existing company-policy behavior. */
        let seeded = applyCompanyRules(policy.source === "none" ? null : policy.settings, defaults);
        if (policy.source !== "none") {
            seeded = seedInternationalCalling(seeded, policy.settings, explicit);
        }
        const office = await SitePolicyService.effective(auth?.company_uuid || "", siteUuid);
        const withOffice = applyCompanyRules(
            office.source === "none" ? null : office.settings,
            seeded.settings,
            explicit,
        );
        return {
            settings: withOffice.settings,
            applied: Array.from(new Set([...seeded.applied, ...withOffice.applied])),
        };
    };

    /**
     * Which locked rules an update would change. Empty means it may proceed.
     */
    static lockedViolations = async (
        auth: IAuth | undefined,
        storedSettings: any,
        incomingSettings: any,
    ): Promise<PolicyField[]> => {
        const policy = await CompanyPolicyService.readPolicy(auth);
        if (policy.source === "none") return [];
        return lockedFieldViolations(policy.settings, storedSettings, incomingSettings);
    };
}
