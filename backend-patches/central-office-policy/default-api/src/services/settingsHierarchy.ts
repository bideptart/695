import {
    PolicyField,
    companyValueForRule,
    readPath,
    readRuleFlags,
    ruleNodePath,
} from "../helpers/companyRuleFlags";
import {
    POLICY_PRECEDENCE,
    POLICY_REGISTRY_KEYS,
    POLICY_REGISTRY_VERSION,
    PolicyDefinition,
    policyDefinitionFor,
} from "./policyRegistry";

export type SettingSource = "company" | "office" | "user" | "none";
export type SettingLockSource = "company" | "office" | null;

export interface ResolvedPolicyField {
    value: any;
    source: SettingSource;
    locked_by: SettingLockSource;
    editable: boolean;
    company: { apply: boolean; locked: boolean; has_value: boolean };
    office: { apply: boolean; locked: boolean; has_value: boolean };
    user_has_value: boolean;
    definition: PolicyDefinition;
}

export interface SettingsHierarchyResult {
    registry_version: number;
    precedence: typeof POLICY_PRECEDENCE;
    fields: Record<PolicyField, ResolvedPolicyField>;
}

export const resolveSettingsHierarchy = (
    companySettings: any,
    officeSettings: any,
    userSettings: any,
): SettingsHierarchyResult => {
    const fields = {} as Record<PolicyField, ResolvedPolicyField>;

    POLICY_REGISTRY_KEYS.forEach((field) => {
        const definition = policyDefinitionFor(field);
        const companyAllowed = definition.scopes.includes("company");
        const officeAllowed = definition.scopes.includes("office");
        const companyFlags = readRuleFlags(companyAllowed ? companySettings : null, field);
        const officeFlags = readRuleFlags(officeAllowed ? officeSettings : null, field);
        const companyValue = companyAllowed && companySettings != null && definition.inherit_value
            ? companyValueForRule(companySettings, field) : undefined;
        const officeValue = officeAllowed && officeSettings != null && definition.inherit_value
            ? companyValueForRule(officeSettings, field) : undefined;
        const userValue = userSettings != null && definition.scopes.includes("user")
            ? readPath(userSettings, ruleNodePath(field)) : undefined;
        const companyHasValue = companyValue !== undefined;
        const officeHasValue = officeValue !== undefined;
        const userHasValue = userValue !== undefined;

        let value: any = undefined;
        let source: SettingSource = "none";
        let lockedBy: SettingLockSource = null;

        if (companyFlags.apply && companyHasValue) {
            value = companyValue;
            source = "company";
        }

        if (companyFlags.locked) {
            lockedBy = "company";
            if (source === "none" && userHasValue) {
                value = userValue;
                source = "user";
            }
        } else {
            if (officeFlags.apply && officeHasValue) {
                value = officeValue;
                source = "office";
            }
            if (officeFlags.locked) {
                lockedBy = "office";
                if (source === "none" && userHasValue) {
                    value = userValue;
                    source = "user";
                }
            } else if (userHasValue) {
                value = userValue;
                source = "user";
            }
        }

        fields[field] = {
            value: value === undefined ? null : value,
            source,
            locked_by: lockedBy,
            editable: lockedBy === null,
            company: {
                apply: companyFlags.apply,
                locked: companyFlags.locked,
                has_value: companyHasValue,
            },
            office: {
                apply: officeFlags.apply,
                locked: officeFlags.locked,
                has_value: officeHasValue,
            },
            user_has_value: userHasValue,
            definition,
        };
    });

    return { registry_version: POLICY_REGISTRY_VERSION, precedence: POLICY_PRECEDENCE, fields };
};
