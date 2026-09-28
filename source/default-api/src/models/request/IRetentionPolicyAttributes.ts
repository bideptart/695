/* One retention rule: what kind of data, over which slice of the company, kept
 * for how long, reachable for how long, and whether a hold stops it going.
 *
 * The two day-counts are deliberately separate. `retain_days` is how long the
 * data EXISTS; `access_days` is how long it is REACHABLE from the product. A
 * customer may want seven years of the first and forty-five days of the second,
 * and collapsing them into one number is the mistake this shape exists to stop.
 */

/** company | site | group | user. Narrowest scope that covers the data wins. */
export type RetentionScopeType = "company" | "site" | "group" | "user";

/** The data kinds a policy can be written against. Strings, not an enum, so a
 *  new kind does not need a migration before it can be governed. */
export type RetentionDataType =
    | "recording"
    | "transcript"
    | "voicemail"
    | "message"
    | "call_record";

/** delete removes it; mask hides it from user-facing search but leaves it
 *  readable to an administrator and to reporting. Masking is not deletion and
 *  must never be described as if it were. */
export type RetentionAction = "delete" | "mask";

export interface IRetentionPolicyAttributes {
    id?: number;
    uuid: string;
    company_uuid: string;
    scope_type: RetentionScopeType;
    /** NULL for a company-level policy - company_uuid already says whose it is. */
    scope_uuid: string | null;
    data_type: RetentionDataType;
    /** NULL = keep indefinitely. That is the behaviour the product has had by
     *  default until now; writing it down makes it a choice instead of an accident. */
    retain_days: number | null;
    /** NULL = as long as it is retained. */
    access_days: number | null;
    action: RetentionAction;
    /** Blocks deletion of everything this policy covers, whatever retain_days
     *  says, until somebody clears it. Survives edits to the rest of the row. */
    legal_hold: boolean;
    legal_hold_reason: string | null;
    legal_hold_set_by: string | null;
    legal_hold_set_at: Date | null;
    updated_by: string | null;
    created_at?: Date;
    updated_at?: Date;
}

export type RetentionPolicyAttributes = Omit<
    IRetentionPolicyAttributes,
    "id" | "created_at" | "updated_at"
>;
