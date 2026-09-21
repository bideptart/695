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
/* The two names the coordinator's summary proposed that the implemented app
   does not destructure. Sending either would simply be dropped. */
ok('3.5  member_uuid is NOT the field name', /member_uuid/.test(roleFn), false);
ok('3.6  member_type is NOT a field', /member_type/.test(roleFn), false);

const dutyFn = fnBody('setSupervisorDutySwitch');
ok('3.7  the duty body names queue_uuid', dutyFn.includes('queue_uuid'), true);
ok('3.8  ... and enabled', dutyFn.includes('enabled'), true);
ok('3.9  CONTROL it does not reuse group_id', /group_id/.test(dutyFn), false);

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
console.log('§7  rooms are OUR rule, and the code says so');
/* ================================================================== */

ok('7.1  there is no room group type in the model',
  M.GROUP_TYPES.includes('room'), false);
ok('7.2  CONTROL the four real ones are all there',
  [...M.GROUP_TYPES].sort(), ['coaching_team', 'contact_centre', 'department', 'office']);
ok('7.3  the cell restricts a room to operator', cell.includes("restrictTo={isRoom ? ['operator'] : undefined}"), true);
/* Comment markers and line wraps are collapsed first — the claim is what the
   file says, not how it happens to be wrapped. */
const prose = (text) => text.replace(/^\s*\*+/gm, ' ').replace(/\s+/g, ' ');
ok('7.4  ... and records that nothing else enforces it',
  /the server has no room concept/i.test(prose(cell)), true);
ok('7.5  CONTROL the same reading does not find an invented claim',
  /the server enforces rooms/i.test(prose(cell)), false);

console.log(`\nrole-model contract: ${checks} checks passed`);
