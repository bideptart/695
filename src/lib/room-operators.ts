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

export interface RoomDevice {
  uuid: string;
  /** `sip_devices.label`, what the admin named the handset. */
  label: string;
  /** `sip_devices.sip_username`, e.g. "2050_p1". */
  sip_username: string;
  site_uuid?: string | null;
  user_uuid?: string | null;
  status?: string | null;
}

/** A member row as `ring_groups.members` and a queue's `members` carry it. */
export interface MemberEntry {
  /** The extension. The existing pickers key on this and so does the switch. */
  value: string;
  label: string;
  email?: string;
  profile?: string | null;
  role?: string | null;
  user_uuid?: string | null;
  /** New, additive: what kind of thing this member is. Absent = a person,
      which is what every row saved before today is. */
  member_kind?: 'person' | 'room';
  /** New, additive: which device, so an admin can find the handset again. */
  device_uuid?: string | null;
}

/** The roles a member row may carry that mean authority over other people. */
export const AUTHORITY_ROLES = ['MANAGER', 'SUPERVISOR', 'ADMIN', 'SUB-ADMIN', 'SUPER-ADMIN'];

/** A device is a room when nobody owns it. */
export const isRoomDevice = (device?: RoomDevice | null): boolean =>
  !!device && !device.user_uuid;

/** "2050_p1" -> "2050". A bare login is returned as it stands. */
export const extensionOfLogin = (login: unknown): string => {
  const text = String(login ?? '').trim();
  const cut = text.indexOf('_p');
  return cut > 0 ? text.slice(0, cut) : text;
};

/** The rooms a picker may offer, at this office when one is chosen. */
export const roomsForPicker = (
  devices: RoomDevice[],
  siteUuid?: string | null,
): RoomDevice[] =>
  devices
    .filter(isRoomDevice)
    .filter((device) => !!extensionOfLogin(device.sip_username))
    .filter((device) => !siteUuid || !device.site_uuid || device.site_uuid === siteUuid);

/** A room turned into the member row the group already understands. */
export const roomAsMember = (device: RoomDevice): MemberEntry => ({
  value: extensionOfLogin(device.sip_username),
  label: device.label || `Room ${extensionOfLogin(device.sip_username)}`,
  role: null,
  user_uuid: null,
  member_kind: 'room',
  device_uuid: device.uuid,
});

/** A member row read back: is this one a room? */
export const isRoomMember = (member?: MemberEntry | null): boolean => {
  if (!member) return false;
  if (member.member_kind === 'room') return true;
  // Rows saved before member_kind existed carry no user_uuid and no email.
  return !member.user_uuid && !member.email && !!member.device_uuid;
};

export interface RoleRefusal {
  ok: boolean;
  message?: string;
}

/**
 * May this member hold this role? The one gate for supervisor, manager and
 * admin on a room.
 */
export const canRoomHoldRole = (member: MemberEntry, role: string | null | undefined): RoleRefusal => {
  if (!isRoomMember(member)) return { ok: true };
  const wanted = String(role || '').trim().toUpperCase();
  if (!wanted) return { ok: true };
  if (AUTHORITY_ROLES.includes(wanted)) {
    return {
      ok: false,
      message:
        `${member.label} is a room phone. A room can ring with the team, but it `
        + 'cannot be a supervisor, a manager or an admin — there is nobody behind it.',
    };
  }
  return { ok: true };
};

/** A group's chosen manager may never be a room. */
export const checkGroupManager = (manager?: MemberEntry | null): RoleRefusal => {
  if (!manager || !isRoomMember(manager)) return { ok: true };
  return {
    ok: false,
    message: `${manager.label} is a room phone and cannot manage a group.`,
  };
};

/**
 * Add a room to a member list. Returns the list unchanged when the room is
 * already on it, so a double click cannot ring a handset twice on one call.
 */
export const addRoomMember = (members: MemberEntry[], device: RoomDevice): MemberEntry[] => {
  const entry = roomAsMember(device);
  if (!entry.value) return members;
  if (members.some((member) => member.value === entry.value)) return members;
  return [...members, entry];
};

/** What the screen says beside the Rooms group, honestly. */
export const ROOM_MEMBER_NOTE =
  'A room phone rings with the team like a person does. It has no mailbox of '
  + 'its own, no sign-in, and it can never be a supervisor.';
