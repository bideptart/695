/* One entry on a company's block list.
 *
 * A block is more than a number: it says what to stop (calls, texts, both),
 * what the caller gets instead, and whose line it protects. The contact book's
 * Blocked tag keeps none of that, which is why this is its own record.
 */
export type BlockedKind = "number" | "prefix" | "anonymous";
export type BlockedScope = "calls" | "messages" | "both";
export type BlockedTreatment = "reject" | "voicemail" | "spam";
/* company: every number the company owns. personal: the numbers that ring
   this person. shared: the listed lines (a department's number, a queue's
   number) - what a supervisor or group admin may block for. */
export type BlockedLine = "company" | "personal" | "shared";

export interface IBlockedNumber {
    _id?: string;
    companyId: string;
    /* number: "+14155551212". prefix: "+1415" (a country code and area code, or
       just a country code). anonymous: "" - the entry matches every call that
       arrives without a caller ID. */
    number: string;
    /* The digits of `number`, no plus - what the switch compares on. */
    digits: string;
    /* The last nine digits, so a caller stored with a country code in one
       place and without it in another still matches. */
    tail: string;
    kind: BlockedKind;
    scope: BlockedScope;
    treatment: BlockedTreatment;
    line: BlockedLine;
    /* The person a personal block protects; "" for a company-wide block. */
    user_uuid: string;
    /* shared: the lines it protects, +E.164, and their digits for the switch. */
    dids: string[];
    did_digits: string[];
    /* The identity of the line set (sorted digits joined by ","), so the
       same number can be blocked once per distinct set of lines. */
    line_key: string;
    label: string;
    reason: string;
    note: string;
    source: string;
    created_by: { uuid: string; name: string };
    /* Kept by the switch and the SMS gateway: how often this entry stopped
       something, and when it last did. */
    hits: number;
    last_hit_at: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}
