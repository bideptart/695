{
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
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.idleSignoutReason = exports.decideIdleSignOuts = exports.decideIdleSignOut = void 0;
/**
 * Pure: given the company's own threshold and one candidate, decide whether
 * to sign them out now. No database, no clock but the one passed in.
 */
function decideIdleSignOut(candidate, idleSignoutMinutes, nowMs) {
    const base = { userUuid: candidate.userUuid, signOut: false, idleMinutes: null };
    if (!(idleSignoutMinutes > 0))
        return base;
    if (candidate.alreadyLoggedOut)
        return base;
    if (!candidate.onDutyOrBreak)
        return base;
    if (candidate.online)
        return base;
    if (candidate.lastSeenMs == null)
        return base;
    const idleMs = nowMs - candidate.lastSeenMs;
    if (idleMs < 0)
        return base;
    const idleMinutes = idleMs / 60000;
    if (idleMinutes < idleSignoutMinutes)
        return { ...base, idleMinutes };
    return { userUuid: candidate.userUuid, signOut: true, idleMinutes };
}
exports.decideIdleSignOut = decideIdleSignOut;
/** The whole list for one company in one pass. */
function decideIdleSignOuts(candidates, idleSignoutMinutes, nowMs) {
    return candidates.map((c) => decideIdleSignOut(c, idleSignoutMinutes, nowMs));
}
exports.decideIdleSignOuts = decideIdleSignOuts;
/** The sentence written on the history row and, if ever surfaced, to a supervisor. */
function idleSignoutReason(idleMinutes) {
    const rounded = idleMinutes != null ? Math.round(idleMinutes) : null;
    return rounded != null
        ? `Signed out automatically after ${rounded} minute${rounded === 1 ? "" : "s"} idle`
        : "Signed out automatically after being idle";
}
exports.idleSignoutReason = idleSignoutReason;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dutyIdleSweep.ts?
}