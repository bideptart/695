import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_PARENT, isSystemRoleRow, normaliseRoleKey, systemRoleUuid } from './role-parent';
import { ROLE_NAMES, roleDisplayName } from '../role-names';

test('"Nothing - start empty" is saved as the narrowest role', () => {
  assert.equal(BLANK_PARENT, 'AGENT');
});

test('the parent is looked up by stored name among the built-in rows only', () => {
  const rows = [
    { role_uuid: 'r-admin', name: 'ADMIN', company_uuid: 'PREDEFINED', type: 'system' },
    { role_uuid: 'r-agent', name: 'Agent', company_uuid: 'PREDEFINED', type: 'system' },
    { role_uuid: 'r-sub', name: 'sub_admin', company_uuid: 'PREDEFINED', type: 'system' },
    /* A company role that happens to be called AGENT must never be picked up as
       the built-in one: the parent is an authorisation gate. */
    { role_uuid: 'c-agent', name: 'AGENT', company_uuid: 'co-1', type: 'custom' },
  ];
  assert.equal(systemRoleUuid(rows, 'AGENT'), 'r-agent');
  assert.equal(systemRoleUuid(rows, 'SUB-ADMIN'), 'r-sub');
  assert.equal(systemRoleUuid(rows, 'MANAGER'), '', 'missing row gives empty, not a guess');
  assert.equal(systemRoleUuid(null, 'AGENT'), '');
});

test('a missing parent stays missing - no role is ever substituted for another', () => {
  /* The bug this replaces: "Group supervisor" named a SUPERVISOR parent, no
     plan has a SUPERVISOR row, and a fallback resolved it to MANAGER - so a
     role labelled supervisor was created as a location admin. Nothing falls
     back now. Every parent either resolves to its own row or fails honestly,
     and the caller refuses the save. */
  const onlyAgent = [{ role_uuid: 'r-agent', name: 'AGENT', company_uuid: 'PREDEFINED' }];
  for (const parent of ['MANAGER', 'SUB-ADMIN', 'ADMIN'] as const) {
    assert.equal(systemRoleUuid(onlyAgent, parent), '', `${parent} must not resolve to AGENT`);
  }
});

test('the stored key is read the same way however the server spells it', () => {
  assert.equal(normaliseRoleKey(' sub_admin '), 'SUB-ADMIN');
  assert.equal(normaliseRoleKey('Sub Admin'), 'SUB-ADMIN');
  assert.equal(normaliseRoleKey('SUB-ADMIN'), 'SUB-ADMIN');
  assert.equal(normaliseRoleKey(null), '');
});

test('a row is built in by either marker the list endpoint uses', () => {
  assert.equal(isSystemRoleRow({ company_uuid: 'PREDEFINED' }), true);
  assert.equal(isSystemRoleRow({ type: 'System' }), true);
  assert.equal(isSystemRoleRow({ company_uuid: 'co-1', type: 'custom' }), false);
  assert.equal(isSystemRoleRow(null), false);
});

/* THE REGRESSION THIS FILE EXISTS FOR
 *
 * The create dialog used to carry its own names for the same jobs the Roles
 * table names - "Full access" for Account owner, "People admin" for Group
 * admin, "Contact centre agent" for Agent - so no row on one screen could be
 * matched to a row on the other. There is one list of names now, and the
 * dialog renders the server's rows through it. */
test('there is exactly one set of role names, and it matches the four built-ins', () => {
  assert.deepEqual(
    [...ROLE_NAMES],
    ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'AGENT'].map(roleDisplayName),
    'ROLE_NAMES must be the four built-ins and nothing invented',
  );
  assert.equal(ROLE_NAMES.length, 4, 'the Roles table shows four; prose must not say five');
  assert.equal(new Set(ROLE_NAMES).size, 4, 'no two roles may share a name');
});

test('Supervisor is not offered, because the platform has no such role', () => {
  assert.equal(
    ROLE_NAMES.includes('Supervisor' as never),
    false,
    'offering it created a location admin under a supervisor name',
  );
  /* The label survives so a stray stored value still reads as words, which is
     not the same as offering the role. */
  assert.equal(roleDisplayName('SUPERVISOR'), 'Supervisor');
});
