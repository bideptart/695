export type BlockedKind = "number" | "prefix" | "anonymous";
export type BlockedScope = "calls" | "messages" | "both";
export type BlockedTreatment = "reject" | "voicemail" | "spam";
export type BlockedLine = "company" | "personal" | "shared";
export interface IBlockedNumber {
    _id?: string;
    companyId: string;
    number: string;
    digits: string;
    tail: string;
    kind: BlockedKind;
    scope: BlockedScope;
    treatment: BlockedTreatment;
    line: BlockedLine;
    user_uuid: string;
    dids: string[];
    did_digits: string[];
    line_key: string;
    label: string;
    reason: string;
    note: string;
    source: string;
    created_by: {
        uuid: string;
        name: string;
    };
    hits: number;
    last_hit_at: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}
