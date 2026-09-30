"use strict";
/* A contact-centre seat is consumed when an agent joins a queue.
 *
 * WHAT THE SEAT MODEL ACTUALLY IS — checked before building a second one
 *
 * Verified in default-api source and on 181 (live, read-only, 21 Sep 2026):
 *   - `companies.licenses` INT is the ceiling. Model: src/models/Company.ts.
 *   - `company_licenses` is one row per seat: uuid, company_uuid, user_uuid
 *     (NULL = a free seat), is_license_revoked. Model: src/models/CompanyLicense.ts.
 *   - Used is counted at src/controllers/UserController.ts:3616 as rows with a
 *     user_uuid and is_license_revoked false.
 * There is ONE undifferentiated seat pool. There is no contact-centre-specific
 * licence anywhere in the platform, and this module does not invent a second
 * billing object — the owner's brief says not to touch billing charges or
 * billing permissions. What it adds is a CEILING ON QUEUE MEMBERSHIP drawn from
 * the seats that already exist, so a company cannot put more agents into contact
 * centres than it has paid for people.
 *
 * WHY THE COUNT IS OF PEOPLE, NOT OF MEMBERSHIPS
 *
 * One agent in four queues is one person using one seat. Counting memberships
 * would refuse a company that has done nothing wrong. `usedSeats` therefore
 * counts DISTINCT people who are in at least one contact centre, which is also
 * why removing somebody's LAST membership is the only removal that frees
 * anything.
 *
 * ATOMICITY
 *
 * The caller must hold the row lock while it checks and then writes: a check
 * that runs outside the transaction lets two admins each see one free seat and
 * both take it. This module is the decision only; `planJoin` returns what the
 * transaction should do, and the service does it under `SELECT ... FOR UPDATE`.
 *
 * No React, no I/O. tests/contact-centre-licences-test.cjs proves it.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.seatSummary = exports.freesSeatOnLeave = exports.planBulkJoin = exports.planJoin = exports.LICENCES_LINK = exports.freeSeats = exports.hasCeiling = exports.usedSeats = void 0;
const usedSeats = (memberships) => new Set(memberships.map((entry) => entry.user_uuid)).size;
exports.usedSeats = usedSeats;
const hasCeiling = (licensed) => typeof licensed === 'number' && Number.isFinite(licensed) && licensed > 0;
exports.hasCeiling = hasCeiling;
const freeSeats = (state) => {
    if (!(0, exports.hasCeiling)(state.licensed))
        return null;
    return Math.max(0, Number(state.licensed) - (0, exports.usedSeats)(state.memberships));
};
exports.freeSeats = freeSeats;
/** The one place the licences screen's path is written down. */
exports.LICENCES_LINK = '/admin-settings/people/licenses';
/**
 * May this person join this contact centre?
 *
 * The refusal names the numbers, because "no licences left" sends an admin
 * hunting and "5 of 5 in use" tells them what to buy.
 */
const planJoin = (state, userUuid) => {
    const used = (0, exports.usedSeats)(state.memberships);
    const licensed = (0, exports.hasCeiling)(state.licensed) ? Number(state.licensed) : null;
    const alreadySeated = state.memberships.some((entry) => entry.user_uuid === userUuid);
    if (alreadySeated || licensed === null) {
        return { ok: true, consumes_seat: !alreadySeated, used, licensed };
    }
    if (used >= licensed) {
        return {
            ok: false,
            code: 'NO_LICENCES',
            message: `No contact-centre licences left — ${used} of ${licensed} in use.`,
            link: exports.LICENCES_LINK,
            consumes_seat: true,
            used,
            licensed,
        };
    }
    return { ok: true, consumes_seat: true, used, licensed };
};
exports.planJoin = planJoin;
/**
 * Adding several agents at once. All or nothing: a member picker that saves
 * four of six and reports a failure leaves the admin unable to tell which four.
 */
const planBulkJoin = (state, userUuids) => {
    const licensed = (0, exports.hasCeiling)(state.licensed) ? Number(state.licensed) : null;
    const seated = new Set(state.memberships.map((entry) => entry.user_uuid));
    const used = seated.size;
    const joining = userUuids.filter((uuid) => !seated.has(uuid));
    const wouldUse = used + joining.length;
    if (licensed === null || wouldUse <= licensed) {
        return { ok: true, consumes_seat: joining.length > 0, used, licensed, would_use: wouldUse };
    }
    return {
        ok: false,
        code: 'NO_LICENCES',
        message: `No contact-centre licences left — ${used} of ${licensed} in use. `
            + `Adding ${joining.length} more would need ${wouldUse}.`,
        link: exports.LICENCES_LINK,
        consumes_seat: true,
        used,
        licensed,
        would_use: wouldUse,
    };
};
exports.planBulkJoin = planBulkJoin;
/**
 * Does leaving this queue give a seat back? Only when it was the person's last
 * contact centre — the seat follows the person, not the membership.
 */
const freesSeatOnLeave = (memberships, userUuid, queueUuid) => {
    const theirs = memberships.filter((entry) => entry.user_uuid === userUuid);
    return theirs.length === 1 && theirs[0].queue_uuid === queueUuid;
};
exports.freesSeatOnLeave = freesSeatOnLeave;
/** "3 of 5 contact-centre licences in use" for the header of the picker. */
const seatSummary = (state) => {
    const used = (0, exports.usedSeats)(state.memberships);
    if (!(0, exports.hasCeiling)(state.licensed))
        return `${used} in contact centres. No licence limit set.`;
    return `${used} of ${state.licensed} contact-centre licences in use.`;
};
exports.seatSummary = seatSummary;
