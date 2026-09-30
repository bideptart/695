"use strict";
/* A room phone as a member of a department, exactly like a person.
 *
 * WHAT A ROOM IS HERE
 *
 * There is no `rooms` table. A room is a `sip_devices` row whose `user_uuid` is
 * NULL — default-api says so itself: src/lib/sipDeviceLogic.ts:566,
 * `return row.user_uuid ? "user" : "room"`. Its extension is not a column; it
 * is the head of `sip_devices.sip_username`, which is stored as `<ext>_p<n>`
 * (`normaliseRoomExtension`, sipDeviceLogic.ts:153). There are 4 such rows live
 * on 181 today.
 *
 * WILL IT ACTUALLY RING? — the question the spec says to answer first
 *
 * Yes, and this is the evidence, read on 181 from /opt/fs-xml-api-1.2.5/dialplan_service.py:
 *   - `department_bridge_target` (line 3214) builds one leg per member
 *     EXTENSION via `person_bridge_legs`.
 *   - `person_bridge_legs` (line 4011) is a browser leg `user/<ext>_web@domain`
 *     plus `desk_legs`.
 *   - `desk_logins` (line 3943) selects from `sip_devices` on
 *     `sip_username = <ext> OR sip_username LIKE <ext>\_p%`. A ROOM phone's
 *     login matches that pattern.
 * So putting a room's extension in `ring_groups.members[].value` already reaches
 * the handset. What it ALSO adds is a `<ext>_web` leg that nothing will ever
 * register, because a room has no browser and no person behind it. The switch
 * delta in backend-patches/fs-xml-api/c12-room-operators/ is exactly that one
 * thing: a member extension that belongs to a room device and to no person gets
 * its desk legs only.
 *
 * THE RULE THAT IS NOT NEGOTIABLE
 *
 * A room may be a member. A room may never be a supervisor, a manager or an
 * admin of anything. There is nobody behind it to hold a permission, and a
 * shared handset in a corridor holding a supervisor's powers is a way in.
 * `canRoomHoldRole` is the single answer and every picker calls it.
 *
 * No React, no I/O. tests/room-operators-test.cjs proves it.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROOM_MEMBER_NOTE = exports.addRoomMember = exports.checkGroupManager = exports.canRoomHoldRole = exports.isRoomMember = exports.roomAsMember = exports.roomsForPicker = exports.extensionOfLogin = exports.isRoomDevice = exports.AUTHORITY_ROLES = void 0;
/** The roles a member row may carry that mean authority over other people. */
exports.AUTHORITY_ROLES = ['MANAGER', 'SUPERVISOR', 'ADMIN', 'SUB-ADMIN', 'SUPER-ADMIN'];
/** A device is a room when nobody owns it. */
const isRoomDevice = (device) => !!device && !device.user_uuid;
exports.isRoomDevice = isRoomDevice;
/** "2050_p1" -> "2050". A bare login is returned as it stands. */
const extensionOfLogin = (login) => {
    const text = String(login !== null && login !== void 0 ? login : '').trim();
    const cut = text.indexOf('_p');
    return cut > 0 ? text.slice(0, cut) : text;
};
exports.extensionOfLogin = extensionOfLogin;
/** The rooms a picker may offer, at this office when one is chosen. */
const roomsForPicker = (devices, siteUuid) => devices
    .filter(exports.isRoomDevice)
    .filter((device) => !!(0, exports.extensionOfLogin)(device.sip_username))
    .filter((device) => !siteUuid || !device.site_uuid || device.site_uuid === siteUuid);
exports.roomsForPicker = roomsForPicker;
/** A room turned into the member row the group already understands. */
const roomAsMember = (device) => ({
    value: (0, exports.extensionOfLogin)(device.sip_username),
    label: device.label || `Room ${(0, exports.extensionOfLogin)(device.sip_username)}`,
    role: null,
    user_uuid: null,
    member_kind: 'room',
    device_uuid: device.uuid,
});
exports.roomAsMember = roomAsMember;
/** A member row read back: is this one a room? */
const isRoomMember = (member) => {
    if (!member)
        return false;
    if (member.member_kind === 'room')
        return true;
    // Rows saved before member_kind existed carry no user_uuid and no email.
    return !member.user_uuid && !member.email && !!member.device_uuid;
};
exports.isRoomMember = isRoomMember;
/**
 * May this member hold this role? The one gate for supervisor, manager and
 * admin on a room.
 */
const canRoomHoldRole = (member, role) => {
    if (!(0, exports.isRoomMember)(member))
        return { ok: true };
    const wanted = String(role || '').trim().toUpperCase();
    if (!wanted)
        return { ok: true };
    if (exports.AUTHORITY_ROLES.includes(wanted)) {
        return {
            ok: false,
            message: `${member.label} is a room phone. A room can ring with the team, but it `
                + 'cannot be a supervisor, a manager or an admin — there is nobody behind it.',
        };
    }
    return { ok: true };
};
exports.canRoomHoldRole = canRoomHoldRole;
/** A group's chosen manager may never be a room. */
const checkGroupManager = (manager) => {
    if (!manager || !(0, exports.isRoomMember)(manager))
        return { ok: true };
    return {
        ok: false,
        message: `${manager.label} is a room phone and cannot manage a group.`,
    };
};
exports.checkGroupManager = checkGroupManager;
/**
 * Add a room to a member list. Returns the list unchanged when the room is
 * already on it, so a double click cannot ring a handset twice on one call.
 */
const addRoomMember = (members, device) => {
    const entry = (0, exports.roomAsMember)(device);
    if (!entry.value)
        return members;
    if (members.some((member) => member.value === entry.value))
        return members;
    return [...members, entry];
};
exports.addRoomMember = addRoomMember;
/** What the screen says beside the Rooms group, honestly. */
exports.ROOM_MEMBER_NOTE = 'A room phone rings with the team like a person does. It has no mailbox of '
    + 'its own, no sign-in, and it can never be a supervisor.';
