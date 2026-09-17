import {
    PolicyField,
    RULE_FIELDS,
    companyValueForRule,
    readPath,
    readRuleFlags,
    ruleNodePath,
} from "../helpers/companyRuleFlags";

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
}

export interface SettingsHierarchyResult {
    precedence: ["company", "office", "user"];
    fields: Record<PolicyField, ResolvedPolicyField>;
}

export const resolveSettingsHierarchy = (
    companySettings: any,
    officeSettings: any,
    userSettings: any,
): SettingsHierarchyResult => {
    const fields = {} as Record<PolicyField, ResolvedPolicyField>;

    RULE_FIELDS.forEach((field) => {
        const companyFlags = readRuleFlags(companySettings, field);
        const officeFlags = readRuleFlags(officeSettings, field);
        const companyValue = companyValueForRule(companySettings, field);
        const officeValue = companyValueForRule(officeSettings, field);
        const userValue = readPath(userSettings, ruleNodePath(field));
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
        };
    });

    return { precedence: ["company", "office", "user"], fields };
};
