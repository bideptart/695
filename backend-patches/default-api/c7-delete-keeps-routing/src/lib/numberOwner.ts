/* Who a number belongs to, as a column (audit row 1.11, Section 1 item 14).
 *
 * Until 14 Sep 2026 "what is this number for" could only be worked out by
 * reading the routing blob (forward_call_actions.call_handling.business_hours)
 * and three screens read it three ways. `did_numbers.owner_type` /
 * `owner_uuid` now hold the answer, written by the DIDNumber model's hooks
 * from the same blob every time it changes, so every reader - the API list,
 * Numbers by line, the main-number logic, reports - can use a column.
 *
 * The routing blob stays the source of truth for the switch; the columns are
 * derived from it, never the other way round. Pure: no database here. */

export type OwnerType = "person" | "group" | "queue" | "menu" | "ai" | "outside" | "voicemail" | "none";

export interface NumberOwner {
    owner_type: OwnerType;
    owner_uuid: string | null;
}

const BY_ROUTE: Record<string, OwnerType> = {
    EXTENSION: "person",
    DEPARTMENT: "group",
    QUEUE: "queue",
    IVR: "menu",
    AI: "ai",
    PHONE: "outside",
    VOICEMAIL: "voicemail",
};

const parse = (raw: unknown): any => {
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    try {
        return JSON.parse(String(raw));
    } catch {
        return null;
    }
};

/** From the routing blob and the direct assignment. A person assignment wins:
 *  the number is theirs even if its routing points elsewhere for now. */
export const ownerFromRouting = (forward_call_actions: unknown, user_uuid?: string | null): NumberOwner => {
    const person = String(user_uuid ?? "").trim();
    if (person) return { owner_type: "person", owner_uuid: person };
    const hours = parse(forward_call_actions)?.call_handling?.business_hours;
    const type = String(hours?.type ?? "").trim().toUpperCase();
    const owner_type = BY_ROUTE[type] || "none";
    if (owner_type === "none") return { owner_type, owner_uuid: null };
    const value = String(hours?.value ?? "").trim();
    return { owner_type, owner_uuid: value || null };
};

/** For a bulk update that only touches some columns: the owner can be settled
 *  when the routing is in the update (the blob decides), or when the person
 *  is set (a person wins). An update touching neither leaves the columns be. */
export const ownerForUpdate = (values: Record<string, any>): NumberOwner | null => {
    if (!values || typeof values !== "object") return null;
    const hasRouting = Object.prototype.hasOwnProperty.call(values, "forward_call_actions");
    const hasPerson = Object.prototype.hasOwnProperty.call(values, "user_uuid");
    if (!hasRouting && !hasPerson) return null;
    if (hasPerson && String(values.user_uuid ?? "").trim()) {
        return { owner_type: "person", owner_uuid: String(values.user_uuid).trim() };
    }
    if (hasRouting) return ownerFromRouting(values.forward_call_actions, null);
    /* user_uuid cleared and no routing in the update: the routing on the row
       decides, but a bulk hook cannot read the row. "none" is the honest
       answer for every caller that does this today (unassign clears both). */
    return { owner_type: "none", owner_uuid: null };
};
