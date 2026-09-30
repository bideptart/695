/**
 * Sign out an agent whose browser has been gone longer than the company
 * allows, so "on duty" on the dialer's own books stops meaning "was on duty
 * at some point and never came back."
 *
 * Neither reference product leaves this open: Dialpad has an Off Duty Timer
 * plus an auto-off-duty on missed calls, Genesys has a named inactivity
 * timeout. We had neither - a disconnected browser immediately reads as
 * On Break (an existing, correct behaviour: no more leads are offered), but
 * nothing ever promotes that to Logged Out, so the person sits there in
 * every duty report for as long as their session document exists.
 *
 * Off by default (0 = off), because turning this on for a company that has
 * not asked for it would silently sign real agents out.
 *
 * The write itself matches QueueRepository.setDuty exactly on purpose - same
 * fields, same history-row shape, same broadcast - so a system sign-out is
 * indistinguishable from a manual one to anything that reads duty, and only
 * `source: "system"` on the history row says who really did it.
 */
export type IdleCandidate = {
    userUuid: string;
    /** true when every queue row for this person already reads Logged Out. */
    alreadyLoggedOut: boolean;
    /** true when the person's own duty status is on_duty or on_break. */
    onDutyOrBreak: boolean;
    /** the user_session document's own words: are they connected right now. */
    online: boolean;
    /** epoch ms of the session's own last-seen stamp, or null if never seen. */
    lastSeenMs: number | null;
};
export type IdleDecision = {
    userUuid: string;
    signOut: boolean;
    idleMinutes: number | null;
};
/**
 * Pure: given the company's own threshold and one candidate, decide whether
 * to sign them out now. No database, no clock but the one passed in.
 */
export declare function decideIdleSignOut(candidate: IdleCandidate, idleSignoutMinutes: number, nowMs: number): IdleDecision;
/** The whole list for one company in one pass. */
export declare function decideIdleSignOuts(candidates: IdleCandidate[], idleSignoutMinutes: number, nowMs: number): IdleDecision[];
/** The sentence written on the history row and, if ever surfaced, to a supervisor. */
export declare function idleSignoutReason(idleMinutes: number | null): string;
