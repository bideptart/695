/* C14 on the website: the reserved names, and reading a role KEY instead of a
   role's name. The control is at the bottom -- "Billing Admin" and every
   custom role name live on 104.194.8.181 must still be accepted, or the rule
   has quietly become a ban on the word admin. */
const {
  RESERVED_ROLE_NAMES, reservedRoleName, reservedRoleNameRule, resolvedRoleKey,
} = require('./reserved-role-names.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- "super admin", in every spelling ---');
for (const spelling of ['Super Admin', 'SUPER-ADMIN', 'SUPERADMIN', 'super admin',
  'Super_Admin', 'super  admin', '  SuPeR-aDmIn  ', 'SUPER_ADMIN', 'super-admin']) {
  t(`${JSON.stringify(spelling)} is refused`, reservedRoleName(spelling) !== null);
}
const superMessage = reservedRoleNameRule('Super Admin', reservedRoleName('Super Admin'));
t('the refusal names the reserved word', superMessage.includes('SUPER-ADMIN'));
t('and quotes what the person typed', superMessage.includes('"Super Admin"'));

console.log('  --- the names that were already reserved ---');
for (const name of ['ADMIN', 'admin', ' Admin ', 'MANAGER', 'Manager',
  'SUB-ADMIN', 'SUB_ADMIN', 'sub-admin', 'AGENT', 'agent', 'Supervisor']) {
  t(`${JSON.stringify(name)} is still refused`, reservedRoleName(name) !== null);
}
t('a built-in keeps its exact wording',
  reservedRoleNameRule('ADMIN', 'ADMIN')
  === '"ADMIN" is the name of a built-in role. Choose a different name.');

console.log('  --- THE CONTROL: these must still be accepted ---');
for (const name of ['Billing Admin', 'Administrator', 'Admin Assistant',
  'Super User', 'Superb Admin', 'Supervisors']) {
  t(`${JSON.stringify(name)} is accepted`, reservedRoleName(name) === null);
}

console.log('  --- every custom role name live on 104.194.8.181, 21 Sep 2026 ---');
for (const name of ['Full access', 'Custom Sub-Admin', 'Company Admin',
  'Reports and monitoring', 'Call flow builder', 'Custom Subadmin',
  'hjbfnvcj', 'kjhfgffv']) {
  t(`${JSON.stringify(name)} stays renameable`, reservedRoleName(name) === null);
}

console.log('  --- nothing at all is not a collision ---');
for (const empty of ['', '   ', null, undefined]) {
  t(`${JSON.stringify(empty)} is not reserved`, reservedRoleName(empty) === null);
}
t('the list holds the five built-ins and three super-admin spellings',
  RESERVED_ROLE_NAMES.length === 8);

console.log('  --- reading the resolved role key, not the role name ---');
t('users.role is read', resolvedRoleKey({ role: 'ADMIN' }) === 'ADMIN');
t('and normalised', resolvedRoleKey({ role: 'sub_admin' }) === 'SUB-ADMIN');
t('the built-in role row is the fallback',
  resolvedRoleKey({ role: '', role_data: { name: 'MANAGER' } }) === 'MANAGER');
t('a custom role NAME is never a key',
  resolvedRoleKey({ custom_role_data: { name: 'SUPER ADMIN' } }) === null);
t('and never overrides one',
  resolvedRoleKey({ role: 'AGENT', custom_role_data: { name: 'ADMIN' } }) === 'AGENT');
t('a uuid in the role column is not a key',
  resolvedRoleKey({ role: '25b563ce-57fd-11f0-a62f-9600043a34b1' }) === null);
t('nothing at all is null', resolvedRoleKey(null) === null && resolvedRoleKey({}) === null);

console.log(`  reserved role names: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
