export type MembershipAction = "suspend" | "restore" | "remove";
export declare const MEMBERSHIP_ACTIONS: ReadonlyArray<MembershipAction>;
export interface SuspendedMarker {
    at: string;
    reason: string;
}
export declare const MARKER_FIELD = "suspended_member";
/** The member entry that is this person. Entries are objects with `user_uuid` (older saves used `value`). */
export declare function memberMatches(member: any, user_uuid: string): boolean;
export declare function marker(now: Date, reason: string): SuspendedMarker;
export interface MembersResult {
    members: any[];
    /** Entries that are this person. */
    matched: any[];
    /** How many entries actually changed. */
    changed: number;
}
/** The roster after the action. Never mutates the input. */
export declare function applyToMembers(members: any, user_uuid: string, action: MembershipAction, now: Date, reason?: string): MembersResult;
/** The Mongo update for this person's `agents` row(s) in one queue; null means delete them. */
export declare function agentUpdateFor(action: MembershipAction, now: Date, reason?: string): Record<string, any> | null;
/** The Mongo update for this person's `tiers` row(s) in one queue; null means delete them. */
export declare function tierUpdateFor(action: MembershipAction, now: Date, reason?: string): Record<string, any> | null;
/**
 * On a queue save the website sends the roster back without knowing about
 * markers. Carry each existing marker onto the incoming entry for the same
 * person, so re-saving a queue never quietly un-suspends somebody.
 */
export declare function carryMarkers(existing: any, incoming: any): any[];
/** The status a rebuilt agent row starts in: a suspended member is never offered. */
export declare function agentStatusForMember(member: any): {
    status: string;
    state: string;
};
/** `1000@1757576519531.mycountrymobile.com` - the agent name the tier row keys on. */
export declare function agentName(extension: unknown, domain: unknown): string;
