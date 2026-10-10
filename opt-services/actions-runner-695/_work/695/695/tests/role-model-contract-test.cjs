#!/usr/bin/env node
/* The screens speak the contract the server lane actually built.
 *
 * Read from the implementation on origin/security/c1-c2-c3-audit-fixes-20260921
 * (e74daa06): `backend-patches/c1-settings-privilege/README.md` §6 and its
 * `tests/contract-app-test.cjs`, which stands up a real Express app. Those are
 * on another branch, so this file pins the shape HERE — a rename on either side
 * breaks a named check rather than a screen in production.
 *
 * It reads the real source of src/services/api, not a stub, because a stub that
 * agreed with the test would prove only that the test agrees with itself.
 * Every "this word is gone" has a control that finds a word known to be there.
 *
 *     node tests/role-model-contract-test.cjs        (exit 0 = pass)
 */

const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

let checks = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, `${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
};

const routes = read('src/services/api/routes.tsx');
const api = read('src/services/api/index.tsx');

/** The body of one exported api function, for field-name checks. */
const fnBody = (name) => {
  const start = api.indexOf(`export const ${name} =`);
  assert.notStrictEqual(start, -1, `no such api function: ${name}`);
  return api.slice(start, start + 700);
};

/* ================================================================== */
console.log('\n§1  the three endpoints, spelled the way the server built them');
/* ================================================================== */

ok('1.1  the capability probe', routes.includes("URL: '/api/meta/role-model'"), true);
ok('1.2  the membership role write', routes.includes("URL: '/api/membership/role'"), true);
ok('1.3  the duty switch', routes.includes("URL: '/api/membership/duty-switch'"), true);
ok('1.4  the scope write is the one that already existed', routes.includes("URL: '/api/person/scope'"), true);

/* The names the screens once PROPOSED and the server did not build. If one
   comes back, it comes back visibly. */
ok('1.5  no invented membership-roles route', /api\/membership\/roles\b/.test(routes), false);
ok('1.6  no invented duty route', /api\/queue\/duty-switch/.test(routes), false);
/* CONTROL: this file really is the routes table and really was searched. */
ok('1.7  CONTROL a route known to be here is found', routes.includes('PERSON_SCOPE_SET'), true);
ok('1.8  CONTROL an invented route is not', routes.includes('ZZQQ_NOT_A_ROUTE'), false);

/* ================================================================== */
console.log('§2  is_admin is NOT sent with a scope');
/* ================================================================== */

const scopeFn = fnBody('setPersonOfficeScope');
/* An admin flag beside a scope is a grant, and grants come from the role
   through the role guard. The server refuses the field; the screen must not
   send it. */
ok('2.1  the scope write does not carry is_admin', /is_admin\s*[:,]/.test(scopeFn), false);
ok('2.2  ... and does not carry is_account_owner either', /is_account_owner/.test(scopeFn), false);
/* THE CONTROL. Without it, 2.1 would also pass on a function that sent
   nothing at all, or on a name this test had misspelled. */
ok('2.3  CONTROL the office list IS sent', /admin_office_ids/.test(scopeFn), true);

/* And nowhere else on the screen half either. */
const card = read('src/pages/admin-settings/roles/admin-scope/office-scope-card.tsx');
ok('2.4  the card does not put is_admin in a payload', /is_admin:\s/.test(card), false);
ok('2.5  CONTROL the card does still READ an admin flag', /person\.isAdmin/.test(card), true);
ok('2.6  ... and points at where a role is really changed', card.includes('ROLE_CHANGE_PATH'), true);

/* ================================================================== */
console.log('§3  the membership role body — the fields the server destructures');
/* ================================================================== */

const roleFn = fnBody('setMembershipRole');
for (const field of ['group_id', 'group_type', 'user_uuid', 'role']) {
  ok(`3.x  the body names ${field}`, roleFn.includes(field), true);
}
/* The person is `user_uuid`, and it stays `user_uuid` for a room too — the
   room's sip_devices uuid travels in the same field. `member_uuid` was never
   built and must not drift back in. */
ok('3.5  member_uuid is NOT the field name', /member_uuid/.test(roleFn), false);

/* `member_type` IS part of the contract as of 8ddf2122: optional, 'user' |
   'room', defaulting to 'user'. The screens send it only for a room, so an
   older server and every row saved before rooms existed are untouched. */
ok('3.6  member_type is an optional field on the body', /member_type\?:/.test(roleFn), true);
ok("3.7  ... and 'room' is the only value the screens ever send",
  /member_type\?:\s*'room'/.test(roleFn), true);
ok('3.8  CONTROL it is optional, not required', /member_type:\s*'room'\s*;/.test(roleFn), false);

const cellSrc = read('src/components/custom/membership-role-cell.tsx');
ok('3.9  the cell sends member_type only when the member is a room',
  cellSrc.includes('...(isRoom ? { member_type: ROOM_MEMBER_TYPE } : {})'), true);
ok('3.10 CONTROL it does not send it unconditionally',
  /^\s*member_type:/m.test(cellSrc), false);

const dutyFn = fnBody('setSupervisorDutySwitch');
ok('3.11 the duty body names queue_uuid', dutyFn.includes('queue_uuid'), true);
ok('3.12 ... and enabled', dutyFn.includes('enabled'), true);
ok('3.13 CONTROL it does not reuse group_id', /group_id/.test(dutyFn), false);

/* Every one of these is called with the toast suppressed, because each answers
   its own failure inline. A toast in the corner is not an answer beside the
   control that caused it. */
for (const name of ['setPersonOfficeScope', 'setMembershipRole', 'setSupervisorDutySwitch', 'getRoleModelCapability']) {
  ok(`3.x  ${name} answers its own failure`, fnBody(name).includes('hideToastOnError'), true);
}

/* ================================================================== */
console.log('§4  the capability answer, in the shape the server sends it');
/* ================================================================== */

const C = require(join(__dirname, 'role-model-capability.build.cjs'));

/* Copied from the server's contract app, verbatim:
   res.json({ success: true, data: { data: { result: { capabilities: { role_model } } } } }) */
const serverSays = (role_model) => ({
  data: { data: { data: { result: { capabilities: { role_model } } } } },
});

const ALL_ON = {
  office_scope: true,
  per_company_roles: true,
  membership_roles: true,
  supervisor_duty_switch: true,
};

/* Axios puts the body under `.data`, so the server's own envelope arrives one
   level deeper than it is written. */
ok('4.1  a fully-on answer is read through the real envelope',
  C.readRoleModelCapability(serverSays(ALL_ON).data), ALL_ON);

/* What the route returns on TODAY's live box: ADMIN_SCOPE_ENFORCE=report and
   migration 001 not run, so office scope and per-company roles are false, and
   membership_roles is false because nothing installs the field at all. */
const today = {
  office_scope: false,
  per_company_roles: false,
  membership_roles: false,
  supervisor_duty_switch: false,
};
ok('4.2  today\'s real answer reads as nothing available',
  C.readRoleModelCapability(serverSays(today).data), today);
ok('4.3  ... which is the same as no answer at all', C.nothingEnforcedYet(today), true);
/* CONTROL: the reader is not simply returning false for everything. */
ok('4.4  CONTROL one capability on is read as on',
  C.readRoleModelCapability(serverSays({ ...today, supervisor_duty_switch: true }).data).supervisor_duty_switch,
  true);

/* ================================================================== */
console.log('§5  the 422 rule text, word for word with the server');
/* ================================================================== */

const M = require(join(__dirname, 'account-role-model.build.cjs'));

/* These three strings are compared against the server's MembershipRoleService
   by its own contract test, which loads THIS file. Pinning them here means a
   reworded message breaks a named check on both sides rather than silently
   showing the customer one sentence and logging another. */
ok('5.1  supervisor-not-here', M.ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE,
  'Supervisor belongs to a contact centre or a coaching team. A department has an admin and operators.');
ok('5.2  unknown group type', M.ROLE_FIT_MESSAGES.UNKNOWN_TYPE,
  'That is not a kind of group we have. Choose an office, a department, a contact centre or a coaching team.');
ok('5.3  unknown role', M.ROLE_FIT_MESSAGES.UNKNOWN_ROLE,
  'A role on a group is Admin, Operator, Supervisor, or none.');

/* The whole matrix the server validates, asked the same way it asks it. */
ok('5.4  supervisor refused on a department',
  M.checkRoleFitsGroup('department', 'supervisor').message, M.ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE);
ok('5.5  supervisor refused on an office',
  M.checkRoleFitsGroup('office', 'supervisor').message, M.ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE);
ok('5.6  CONTROL supervisor allowed on a contact centre',
  M.checkRoleFitsGroup('contact_centre', 'supervisor'), null);
ok('5.7  CONTROL supervisor allowed on a coaching team',
  M.checkRoleFitsGroup('coaching_team', 'supervisor'), null);
ok('5.8  CONTROL operator allowed on a department',
  M.checkRoleFitsGroup('department', 'operator'), null);
/* The server treats all three of these as "clear the role", not as an error. */
for (const empty of ['', 'none', null]) {
  ok(`5.x  clearing a role (${JSON.stringify(empty)}) is not a refusal`,
    M.checkRoleFitsGroup('department', empty), null);
}

/* ================================================================== */
console.log('§6  the id shape is part of the contract');
/* ================================================================== */

const QUEUE_ID = '65f0a1b2c3d4e5f60718293a';
const UUID = '11111111-1111-4111-8111-111111111111';

const cell = read('src/components/custom/membership-role-cell.tsx');
ok('6.1  the cell checks the id shape before sending', cell.includes('groupIdFitsType'), true);
ok('6.2  ... and says so rather than letting the server guess', cell.includes('Save this'), true);

/* The shapes themselves, from the model the server mirrors. */
ok('6.3  a 24-hex id is a contact centre id', M.isGroupIdLike(QUEUE_ID), true);
ok('6.4  a uuid is an office id', M.isOfficeIdLike(UUID), true);
ok('6.5  CONTROL a uuid is NOT a 24-hex ObjectId', /^[0-9a-f]{24}$/i.test(UUID), false);
ok('6.6  CONTROL a 24-hex id is not a uuid', M.isOfficeIdLike(QUEUE_ID), false);

/* ================================================================== */
console.log('§7  a room is a kind of MEMBER, and the server enforces it too');
/* ================================================================== */

/* Rooms did not become a fifth group type. They are a member whose handset
   nobody owns, which is why there is nobody behind it to hold authority. */
ok('7.1  there is still no room group type in the model',
  M.GROUP_TYPES.includes('room'), false);
ok('7.2  CONTROL the four real ones are all there',
  [...M.GROUP_TYPES].sort(), ['coaching_team', 'contact_centre', 'department', 'office']);
ok('7.3  the cell restricts a room to operator', cell.includes("restrictTo={isRoom ? ['operator'] : undefined}"), true);

/* Comment markers and line wraps are collapsed first — the claim is what the
   file says, not how it happens to be wrapped. */
const prose = (text) => text.replace(/^\s*\*+/gm, ' ').replace(/\s+/g, ' ');
ok('7.4  the file no longer claims the screen guards this alone',
  /the server has no room concept/i.test(prose(cell)), false);
ok('7.5  ... it says the server enforces it too',
  /The server enforces this\s*too/i.test(prose(cell)), true);
ok('7.6  ... and that a room is a member, not a group type',
  /A ROOM IS A KIND OF MEMBER, NOT A KIND OF GROUP/i.test(prose(cell)), true);

/* The refusal text, word for word with the server's ROOM_MESSAGES.AUTHORITY.
   A hyphen rather than a dash, and "manager" rather than "admin" alone, are
   the server's choices, kept so one rule never reads as two. */
const R = require(join(__dirname, 'room-membership-rule.build.cjs'));
ok('7.7  the room refusal matches the server word for word', R.ROOM_AUTHORITY_MESSAGE,
  'That is a room phone. A room can ring with the team, but it cannot be a supervisor, a manager or an admin - there is nobody behind it.');
ok('7.8  the not-found text matches too', R.ROOM_NOT_FOUND_MESSAGE,
  'That is not a room phone we recognise.');
ok('7.9  ... and the one for a handset that has an owner', R.ROOM_IS_A_PERSON_MESSAGE,
  'That handset belongs to a person, so give the person the role, not the handset.');

/* Read through the optional chain so a rule that wrongly ALLOWS one of these
   fails as a named assertion rather than crashing on a null. */
ok('7.10 a room may not be an admin',
  R.checkRoomMayHoldRole('admin')?.message ?? 'ALLOWED', R.ROOM_AUTHORITY_MESSAGE);
ok('7.11 a room may not be a supervisor',
  R.checkRoomMayHoldRole('supervisor')?.message ?? 'ALLOWED', R.ROOM_AUTHORITY_MESSAGE);
ok('7.12 CONTROL a room MAY be an operator', R.checkRoomMayHoldRole('operator'), null);
ok('7.13 CONTROL clearing a room\'s role is allowed', R.checkRoomMayHoldRole(null), null);
ok('7.14 the value sent for a room is the server\'s own', R.ROOM_MEMBER_TYPE, 'room');

/* The C12 lane owns this rule in src/lib/room-operators.ts. That file is on
   another branch; when it lands, the two must agree. Checked the same
   conditional way the server's own contract test checks it, rather than
   creating the file here and colliding with the lane that owns it. */
const { existsSync } = require('node:fs');
const roomLib = join(root, 'src/lib/room-operators.ts');
if (existsSync(roomLib)) {
  const rl = readFileSync(roomLib, 'utf8');
  /* C12 states the rule as a deny-list compared in upper case, so read the list itself. */
  const list = (rl.match(/AUTHORITY_ROLES\s*=\s*\[([^\]]*)\]/) || [])[1] || '';
  const denied = [...list.matchAll(/['"]([A-Z-]+)['"]/g)].map((m) => m[1]);
  ok('7.15 C12 has landed, and it agrees a room may be an operator', denied.length > 0 && !denied.includes('OPERATOR'), true);
  ok('7.16 ... and does not let a room be an admin or a supervisor',
    denied.includes('ADMIN') && denied.includes('SUPERVISOR'), true);
  ok('7.17 ... and C12 compares the role in upper case, so the lower-case wire value is caught', /toUpperCase\(\)/.test(rl), true);
} else {
  console.log('  ...   src/lib/room-operators.ts is not on this branch (C12 lane); the rule is');
  console.log('        mirrored in membership-role-cell.tsx and checked against the server above.');
}

console.log(`\nrole-model contract: ${checks} checks passed`);
