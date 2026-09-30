export declare const POLICY_FIELDS: {
    readonly voicemail: "voicemail_pin.override";
    readonly recording: "recording.override";
    readonly transcription: "transcription.override";
    readonly ai_call_monitoring: "ai_call_monitoring.override";
    readonly display_number: "display_number.override";
    readonly business_hours: "operational_hours.override";
    readonly regional: "operational_hours.regional.override";
    readonly role: "role.override";
};
export type PolicyField = keyof typeof POLICY_FIELDS;
export declare const RULE_FLAG_KEYS: readonly string[];
export interface RuleFlags {
    apply: boolean;
    locked: boolean;
}
export interface RuleFlagsRead extends RuleFlags {
    isLegacy: boolean;
}
export type RuleFieldRef = PolicyField | string;
export declare const readPath: (source: any, path: string) => any;
export declare const setPath: (source: any, path: string, value: any) => any;
export declare const RULE_NODE_PATHS: Record<PolicyField, string>;
export declare const RULE_FIELDS: PolicyField[];
export declare const ruleNodePath: (field: RuleFieldRef) => string;
export declare const legacyOverrideFor: ({ apply }: RuleFlags) => boolean;
export declare const readRuleFlags: (settings: any, field: RuleFieldRef) => RuleFlagsRead;
export declare const writeRuleFlags: (settings: any, field: RuleFieldRef, { apply, locked }: RuleFlags) => any;
export declare const describeRuleFlags: ({ apply, locked }: RuleFlags) => string;
export declare const APPLY_FIELDS: readonly PolicyField[];
export declare const stripRuleFlags: (value: any) => any;
export declare const companyValueForRule: (companySettings: any, field: PolicyField) => any;
export interface ApplyResult {
    settings: any;
    applied: PolicyField[];
}
/**
 * Seed a person's settings from the company's rules.
 *
 * `base` is the generated default record. Every APPLY_FIELDS rule with `apply` on
 * writes the company value over it. `explicit` is whatever the caller actually sent
 * for the person; anything present there wins over both, because an admin filling in
 * a new person on purpose is not something the company default should undo. Nothing
 * passed in is mutated.
 */
export declare const applyCompanyRules: (companySettings: any, base: any, explicit?: any) => ApplyResult;
interface MaterialValue {
    present: boolean;
    value: any;
}
export declare const materialValueForRule: (settings: any, field: PolicyField) => MaterialValue;
/**
 * The locked rules an incoming settings object would change.
 *
 * Compares the MATERIAL value (see above) of the incoming node against the stored
 * node for each locked rule. A rule the incoming object carries nothing for is not
 * a change - the update path only touches what it is sent. A locked rule where the
 * person had nothing stored and now sends something that behaves differently from
 * nothing IS a change: the company said hands off. Sending back the same behaviour
 * in a different shape is never a change.
 *
 * Returns the offending rule names; empty means the update may go ahead.
 */
export declare const lockedFieldViolations: (companySettings: any, storedSettings: any, incomingSettings: any) => PolicyField[];
export {};
