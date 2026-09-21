/* C14 on the website: the reserved names, and reading a role KEY instead of a
   role's name.

   V2, after the 21 September audit. V1 compared upper-cased text with spaces,
   hyphens and underscores stripped; seven spellings that all DISPLAY as
   "Super Admin" walked round it. All nineteen of the auditor's spellings are
   below and every one must be refused.

   The control is at the bottom -- "Billing Admin", every custom role name live
   on 104.194.8.181, and a name written wholly in another alphabet must all
   still be accepted, or the rule has become a ban on the word admin or a ban
   on not writing in English. */
const {
  RESERVED_ROLE_NAMES, reservedRoleName, reservedRoleNameRule,
  roleNameRefusal, roleNameSkeleton, mixedScriptWord, resolvedRoleKey,
} = require('./reserved-role-names.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log("  --- the auditor's nineteen spellings, every one refused ---");
const SPELLINGS = [
  ['plain', 'Super Admin'],
  ['hyphen', 'SUPER-ADMIN'],
  ['underscore', 'Super_Admin'],
  ['double space', 'super  admin'],
  ['surrounding spaces', '  SuPeR-aDmIn  '],
  ['mixed case', 'sUpEr aDmIn'],
  ['spaced out letters', 'S U P E R ADMIN'],
  ['non-breaking space', 'Super Admin'],
  ['tab', 'Super\tAdmin'],
  ['newline', 'Super\nAdmin'],
  ['NFD decomposed', 'Super Admin'.normalize('NFD')],
  ['Turkish dotless i', 'Super Admın'],
  ['full stop (V1 leak)', 'SUPER.ADMIN'],
  ['trailing digit (V1 leak)', 'superadmin2'],
  ['Cyrillic a (V1 leak)', 'Super аdmin'],
  ['Cyrillic p (V1 leak)', 'Suрer Admin'],
  ['zero-width space (V1 leak)', 'Super​Admin'],
  ['zero-width joiner (V1 leak)', 'Super‍Admin'],
  ['fullwidth (V1 leak)', 'Ｓｕｐｅｒ Admin'],
  ['bidi override + digits', '‮Super Admin‬7'],
  ['Greek Rho', 'SuΡer Admin'],
];
for (const [label, name] of SPELLINGS) {
  t(`${label} is refused`, !!roleNameRefusal(name));
  t(`${label} has the skeleton superadmin`, roleNameSkeleton(name) === 'superadmin',
    roleNameSkeleton(name));
}
const superMessage = roleNameRefusal('Super Admin');
t('the refusal names the reserved word', superMessage.includes('SUPER-ADMIN'));
t('and quotes what the person typed', superMessage.includes('"Super Admin"'));

console.log('  --- the names that were already reserved ---');
for (const name of ['ADMIN', 'admin', ' Admin ', 'A͡dmin', 'Аdmin', 'admin9',
  'AD.MIN', 'MANAGER', 'Manager', 'SUB-ADMIN', 'Sub Admin', 'sub_admin',
  'AGENT', 'аgent', 'Supervisor']) {
  t(`${JSON.stringify(name)} is still refused`, !!roleNameRefusal(name));
}
t('a built-in keeps its exact wording',
  reservedRoleNameRule('ADMIN', 'ADMIN')
  === '"ADMIN" is the name of a built-in role. Choose a different name.');

console.log('  --- a homograph is refused even when it is not reserved ---');
const mixed = roleNameRefusal('Biмlling Admin');
t('one word mixing Cyrillic and Latin is refused', !!mixed);
t('and the message says which word and why',
  !!mixed && mixed.includes('two alphabets') && mixed.includes('one alphabet'), String(mixed));
t('mixedScriptWord names the offending word alone',
  mixedScriptWord('Biмlling Admin') === 'Biмlling');
t('a clean name has no mixed-script word', mixedScriptWord('Billing Admin') === null);

console.log('  --- THE CONTROL: these must still be accepted ---');
for (const name of ['Billing Admin', 'Administrator', 'Admin Assistant',
  'Super User', 'Superb Admin', 'Supervisors', 'Super Admin Assistant',
  'Café Admin']) {
  t(`${JSON.stringify(name)} is accepted`, roleNameRefusal(name) === null,
    String(roleNameRefusal(name)));
}

console.log('  --- every custom role name live on 104.194.8.181, 21 Sep 2026 ---');
for (const name of ['Full access', 'Custom Sub-Admin', 'Company Admin',
  'Reports and monitoring', 'Call flow builder', 'Custom Subadmin',
  'hjbfnvcj', 'kjhfgffv']) {
  t(`${JSON.stringify(name)} stays renameable`, roleNameRefusal(name) === null,
    String(roleNameRefusal(name)));
}

console.log('  --- a name in another alphabet is a real name, not a bypass ---');
t('wholly Cyrillic is accepted',
  roleNameRefusal('Суперадмин') === null);
t('wholly Devanagari is accepted',
  roleNameRefusal('व्यवस्थापक') === null);
t('a Devanagari word beside an English one is accepted',
  roleNameRefusal('हिंदी Admin') === null,
  String(roleNameRefusal('हिंदी Admin')));
t('and does NOT collapse to the skeleton admin',
  roleNameSkeleton('हिंदी Admin') !== 'admin',
  roleNameSkeleton('हिंदी Admin'));
t('wholly Arabic is accepted', roleNameRefusal('مدير') === null);

console.log('  --- nothing at all is not a collision ---');
for (const empty of ['', '   ', '​​', null, undefined]) {
  t(`${JSON.stringify(empty)} is not reserved`, roleNameRefusal(empty) === null);
}
t('the list holds the five built-ins and three super-admin spellings',
  RESERVED_ROLE_NAMES.length === 8);
t('reservedRoleName still answers on its own', reservedRoleName('Super Admin') === 'SUPER-ADMIN');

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
