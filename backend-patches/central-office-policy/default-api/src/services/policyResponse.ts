import { SettingsHierarchyResult } from "./settingsHierarchy";

// Policy explanation is not credential retrieval. Only the shared voicemail
// policy is returned, never PINs, hashes or private mailbox credentials.
// Internal resolution and stored user settings are not changed.
export const policyFieldsForResponse = (resolved: SettingsHierarchyResult): SettingsHierarchyResult["fields"] => {
    const voicemail = resolved.fields.voicemail;
    const value = voicemail.value;
    const safeValue = value && typeof value === "object" && !Array.isArray(value)
        ? ["YES", "NO", true, false].includes(value.voicemail_to_text)
            ? { voicemail_to_text: value.voicemail_to_text }
            : {}
        : null;
    return { ...resolved.fields, voicemail: { ...voicemail, value: safeValue } };
};
