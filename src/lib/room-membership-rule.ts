/* What a ROOM may be inside a group, as a pure rule.
 *
 * A room is a member, not a kind of group. The four group types are unchanged
 * (office, department, contact centre, coaching team); a room is a
 * `sip_devices` row nobody owns, so a department's or an office's operator
 * list can carry a common-area handset instead of a person. There is nobody
 * behind it, so there is nobody to hold authority: a room may ring with the
 * team and do nothing else.
 *
 * THE C12 LANE OWNS THIS RULE, in `src/lib/room-operators.ts`
 * (origin/build/c12-service-half-20260921). That file is on another branch, so
 * this mirrors it rather than importing it, under a different name so the two
 * cannot collide when C12 lands. The server's contract test asserts the two
 * agree once both are present, and tests/role-model-contract-test.cjs checks
 * the same thing from this side.
 *
 * The wording is the SERVER'S, word for word (ROOM_MESSAGES.AUTHORITY), so a
 * refusal reads the same whether the screen or the server produced it. Its
 * hyphen and its "a manager" are deliberate: one rule must never read as two.
 *
 * Pure: no React, no request.
 */

import { MembershipRole } from "./account-role-model";

/** Everything a room may hold. Anything else has nobody behind it. */
export const ROOM_ALLOWED_ROLES: ReadonlyArray<string> = ["operator"];

/** The value sent to the server for a room member. Omitted for a person, so
    the server's own default ('user') covers every row saved before rooms. */
export const ROOM_MEMBER_TYPE = "room" as const;

export const ROOM_AUTHORITY_MESSAGE =
    "That is a room phone. A room can ring with the team, but it cannot be a supervisor, a manager or an admin - there is nobody behind it.";

/** Refused by the server with a 403 when the handset is another company's, and
    with a 422 when it is not a handset at all. Both read the same on purpose —
    another company's room must not be distinguishable from one that does not
    exist. */
export const ROOM_NOT_FOUND_MESSAGE = "That is not a room phone we recognise.";

/** A handset that DOES belong to somebody is not a room. */
export const ROOM_IS_A_PERSON_MESSAGE =
    "That handset belongs to a person, so give the person the role, not the handset.";

/** May a room hold this role? Null when it may. Clearing a role is always
    allowed — "none" is not a role a room is being given. */
export function checkRoomMayHoldRole(role: MembershipRole | string | null | undefined): { message: string } | null {
    const wanted = String(role ?? "").trim().toLowerCase();
    if (wanted === "" || wanted === "null" || wanted === "none") return null;
    return ROOM_ALLOWED_ROLES.includes(wanted) ? null : { message: ROOM_AUTHORITY_MESSAGE };
}

export default checkRoomMayHoldRole;
