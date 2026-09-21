var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var roomOperators_exports = {};
__export(roomOperators_exports, {
  AUTHORITY_ROLES: () => AUTHORITY_ROLES,
  ROOM_MEMBER_NOTE: () => ROOM_MEMBER_NOTE,
  addRoomMember: () => addRoomMember,
  canRoomHoldRole: () => canRoomHoldRole,
  checkGroupManager: () => checkGroupManager,
  extensionOfLogin: () => extensionOfLogin,
  isRoomDevice: () => isRoomDevice,
  isRoomMember: () => isRoomMember,
  roomAsMember: () => roomAsMember,
  roomsForPicker: () => roomsForPicker
});
module.exports = __toCommonJS(roomOperators_exports);
const AUTHORITY_ROLES = ["MANAGER", "SUPERVISOR", "ADMIN", "SUB-ADMIN", "SUPER-ADMIN"];
const isRoomDevice = (device) => !!device && !device.user_uuid;
const extensionOfLogin = (login) => {
  const text = String(login ?? "").trim();
  const cut = text.indexOf("_p");
  return cut > 0 ? text.slice(0, cut) : text;
};
const roomsForPicker = (devices, siteUuid) => devices.filter(isRoomDevice).filter((device) => !!extensionOfLogin(device.sip_username)).filter((device) => !siteUuid || !device.site_uuid || device.site_uuid === siteUuid);
const roomAsMember = (device) => ({
  value: extensionOfLogin(device.sip_username),
  label: device.label || `Room ${extensionOfLogin(device.sip_username)}`,
  role: null,
  user_uuid: null,
  member_kind: "room",
  device_uuid: device.uuid
});
const isRoomMember = (member) => {
  if (!member) return false;
  if (member.member_kind === "room") return true;
  return !member.user_uuid && !member.email && !!member.device_uuid;
};
const canRoomHoldRole = (member, role) => {
  if (!isRoomMember(member)) return { ok: true };
  const wanted = String(role || "").trim().toUpperCase();
  if (!wanted) return { ok: true };
  if (AUTHORITY_ROLES.includes(wanted)) {
    return {
      ok: false,
      message: `${member.label} is a room phone. A room can ring with the team, but it cannot be a supervisor, a manager or an admin \u2014 there is nobody behind it.`
    };
  }
  return { ok: true };
};
const checkGroupManager = (manager) => {
  if (!manager || !isRoomMember(manager)) return { ok: true };
  return {
    ok: false,
    message: `${manager.label} is a room phone and cannot manage a group.`
  };
};
const addRoomMember = (members, device) => {
  const entry = roomAsMember(device);
  if (!entry.value) return members;
  if (members.some((member) => member.value === entry.value)) return members;
  return [...members, entry];
};
const ROOM_MEMBER_NOTE = "A room phone rings with the team like a person does. It has no mailbox of its own, no sign-in, and it can never be a supervisor.";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AUTHORITY_ROLES,
  ROOM_MEMBER_NOTE,
  addRoomMember,
  canRoomHoldRole,
  checkGroupManager,
  extensionOfLogin,
  isRoomDevice,
  isRoomMember,
  roomAsMember,
  roomsForPicker
});
