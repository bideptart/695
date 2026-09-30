/* A room phone as a member of a department, and the one thing it may never be.
 *
 * The rule under test is that a room rings with the team exactly like a person,
 * and can never hold a role that means authority over people. The control is a
 * real person holding that same role without complaint.
 */

const {
  isRoomDevice,
  extensionOfLogin,
  roomsForPicker,
  roomAsMember,
  isRoomMember,
  canRoomHoldRole,
  checkGroupManager,
  addRoomMember,
  AUTHORITY_ROLES,
  ROOM_MEMBER_NOTE,
} = require('./room-operators.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

const RECEPTION = {
  uuid: 'dev-1', label: 'Reception', sip_username: '2050_p1', site_uuid: 'mumbai', user_uuid: null,
};
const ASHAS_PHONE = {
  uuid: 'dev-2', label: "Asha's desk", sip_username: '2001_p1', site_uuid: 'mumbai', user_uuid: 'u-1',
};

/* ---- What a room is ------------------------------------------------------- */

ok('a device with no owner is a room', isRoomDevice(RECEPTION) === true);
ok("CONTROL: a device with an owner is a person's phone", isRoomDevice(ASHAS_PHONE) === false);

is('the extension is the head of the sip login', extensionOfLogin('2050_p1'), '2050');
is('a second handset on the same extension reads the same', extensionOfLogin('2050_p2'), '2050');
is('a bare login is its own extension', extensionOfLogin('2050'), '2050');
is('nothing is nothing', extensionOfLogin(null), '');

/* ---- The picker's Rooms group -------------------------------------------- */

{
  const offered = roomsForPicker([RECEPTION, ASHAS_PHONE], 'mumbai');
  is('only rooms are offered', offered.map((d) => d.uuid), ['dev-1']);
}

is('a room at another office is left out',
  roomsForPicker([RECEPTION], 'delhi').length, 0);
is('CONTROL: with no office chosen every room is offered',
  roomsForPicker([RECEPTION], null).length, 1);
is('a device with no usable login is left out',
  roomsForPicker([{ uuid: 'x', label: 'Broken', sip_username: '', user_uuid: null }], null).length, 0);

/* ---- A room becomes a member row the group already understands ----------- */

{
  const member = roomAsMember(RECEPTION);
  is('the member is keyed on the extension, like every other member', member.value, '2050');
  is('it is labelled with the handset name', member.label, 'Reception');
  is('it carries no role', member.role, null);
  is('it carries no person', member.user_uuid, null);
  is('it says what it is', member.member_kind, 'room');
  is('it says which device, so the handset can be found again', member.device_uuid, 'dev-1');
}

is('an unlabelled room still gets a name',
  roomAsMember({ uuid: 'x', label: '', sip_username: '2077_p1', user_uuid: null }).label, 'Room 2077');

ok('a room member reads back as a room', isRoomMember(roomAsMember(RECEPTION)) === true);
ok('CONTROL: a person member does not',
  isRoomMember({ value: '2001', label: 'Asha', email: 'a@x.com', user_uuid: 'u-1' }) === false);
ok('a row saved before member_kind existed still reads as a room',
  isRoomMember({ value: '2050', label: 'Reception', device_uuid: 'dev-1' }) === true);

/* ---- THE RULE: a room can never hold authority --------------------------- */

const roomMember = roomAsMember(RECEPTION);
const personMember = { value: '2001', label: 'Asha', email: 'a@x.com', user_uuid: 'u-1' };

AUTHORITY_ROLES.forEach((role) => {
  ok(`a room refused ${role}`, canRoomHoldRole(roomMember, role).ok === false);
  ok(`CONTROL: a person accepted as ${role}`, canRoomHoldRole(personMember, role).ok === true);
});

ok('the refusal explains why in plain words',
  canRoomHoldRole(roomMember, 'SUPERVISOR').message.includes('nobody behind it'));
ok('the refusal names the handset',
  canRoomHoldRole(roomMember, 'SUPERVISOR').message.includes('Reception'));

is('a room with no role at all is fine', canRoomHoldRole(roomMember, null), { ok: true });
is('a lower-case role name is still refused', canRoomHoldRole(roomMember, 'supervisor').ok, false);

ok("a room cannot be a group's manager", checkGroupManager(roomMember).ok === false);
ok('CONTROL: a person can', checkGroupManager(personMember).ok === true);
ok('no manager at all is fine', checkGroupManager(null).ok === true);

/* ---- Adding to a list ----------------------------------------------------- */

{
  const once = addRoomMember([personMember], RECEPTION);
  is('the room joins the list', once.length, 2);
  const twice = addRoomMember(once, RECEPTION);
  is('adding it again changes nothing, so it cannot ring twice', twice.length, 2);
}

is('a device with no extension is not added',
  addRoomMember([], { uuid: 'x', label: 'Broken', sip_username: '', user_uuid: null }).length, 0);

/* ---- What the screen says ------------------------------------------------- */

ok('the note says a room has no mailbox', ROOM_MEMBER_NOTE.includes('no mailbox'));
ok('the note says it can never supervise', ROOM_MEMBER_NOTE.includes('never be a supervisor'));

console.log(`room-operators: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
